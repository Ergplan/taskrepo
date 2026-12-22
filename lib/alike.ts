// Spots a client name that looks like one that already exists, so "Lumex Tech" is not added beside "Lumax" by
// accident. Plain text work only (no server code), so the forms use it while a person types and the server uses the
// same rule when saving.

// Words that say nothing about which client it is.
const GENERIC = new Set(['pvt', 'private', 'ltd', 'limited', 'llp', 'inc', 'co', 'company', 'corp', 'corporation', 'india', 'group', 'industries', 'industry',
  'enterprises', 'enterprise', 'tech', 'technologies', 'technology', 'solutions', 'services', 'international', 'global', 'and', 'the', 'of']);

const words = (name: string) =>
  name.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['’]s\b/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().split(' ')
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)); // Beverages = Beverage

// A number or a single letter in a name is there on purpose: Unit 1 and Unit 2, Plant A and Plant B are different.
const isMark = (w: string) => w.length === 1 || /^\d+$/.test(w);
const marks = (name: string) => words(name).filter(isMark).sort().join(' ');

const core = (name: string) => {
  const all = words(name).filter((w) => !isMark(w));
  const kept = all.filter((w) => !GENERIC.has(w));
  return kept.length ? kept : all;
};

// How many single-letter changes turn one word into the other (a swap of two neighbours counts as one).
function distance(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

// One typo in a word of five letters or more, two in a word of nine or more. Short names (BRPL, BYPL) must match exactly.
const near = (a: string, b: string) => {
  if (a === b) return true;
  const short = Math.min(a.length, b.length);
  return short >= 5 && distance(a, b) <= (short >= 9 ? 2 : 1);
};

export const sameName = (a: string, b: string) => a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase();

export function alike(a: string, b: string) {
  if (sameName(a, b)) return true;
  if (marks(a) !== marks(b)) return false;
  const x = core(a), y = core(b);
  if (!x.length || !y.length) return false;
  if (near(x.join(''), y.join(''))) return true; // Spark-Minda = SparkMinda, Mantangi Rubber = Mantangi Rubbers
  // Every word of the shorter name is in the longer one: Lumex Tech ~ Lumax, Haldiram ~ Haldiram Noida.
  const [few, many] = x.length <= y.length ? [x, y] : [y, x];
  return few.every((w) => many.some((m) => near(w, m)));
}

// The existing client a new name looks like, if any. `same` is true when only capitals or spaces differ.
export function lookalike(name: string, existing: string[]): { name: string; same: boolean } | null {
  const typed = name.replace(/\s+/g, ' ').trim();
  if (typed.length < 2) return null;
  const same = existing.find((n) => sameName(n, typed));
  if (same) return { name: same, same: true };
  const like = existing.find((n) => alike(n, typed));
  return like ? { name: like, same: false } : null;
}

export const alikeMessage = (typed: string, like: string) =>
  `"${typed}" looks like "${like}", which is already a client. If it is the same client, use ${like}. If it really is a different one, tick "This is a different client" and add it again.`;
