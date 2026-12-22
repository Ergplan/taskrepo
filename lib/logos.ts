import { randomBytes } from 'node:crypto';
import { PARTY } from './board';
import { change, getState, type State } from './data';
import { readDoc, writeDoc } from './store';

// Clients without an uploaded logo get one made for them.
// With OPENAI_API_KEY set, an image model draws a simple mark; otherwise (or if that fails) a clean monogram is drawn here.
const MODEL = process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2.5-sunburst';
const tones = [
  ['#7f9cc7', '#4f6d99'],
  ['#d7a77e', '#a9744a'],
  ['#8fb59a', '#5d8a6b'],
  ['#a99bc9', '#76689c'],
  ['#d3a0ac', '#a36b7a'],
  ['#86b8b6', '#548583'],
];
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function monogram(name: string, color: number) {
  const letters = name.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?';
  const [a, b] = tones[color % tones.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".45"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><rect width="96" height="96" rx="22" fill="url(#g)"/><rect width="96" height="96" rx="22" fill="url(#s)"/><text x="48" y="61" text-anchor="middle" font-family="Urbanist, Helvetica, Arial, sans-serif" font-size="${letters.length > 1 ? 38 : 46}" font-weight="700" fill="#fff">${esc(letters)}</text></svg>`;
  return { type: 'image/svg+xml', data: Buffer.from(svg).toString('base64') };
}

async function drawn(name: string) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  const prompt =
    `A simple, modern, flat vector logo mark for a company called "${name}". One clean geometric symbol with at most one short word, ` +
    'muted professional colours, centred on a plain off-white background, no mockup, no photo, no gradients beyond a subtle one.';
  const ask = (extra: Record<string, unknown>) =>
    fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, prompt, size: '1024x1024', n: 1, ...extra }),
      signal: AbortSignal.timeout(90_000),
    });
  let res = await ask({ output_format: 'webp', output_compression: 70, quality: 'low' });
  if (res.status === 400) res = await ask({});
  if (!res.ok) return null;
  const b64 = (await res.json())?.data?.[0]?.b64_json;
  if (typeof b64 !== 'string' || !b64) return null;
  const head = Buffer.from(b64.slice(0, 24), 'base64');
  const type = head.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : head[0] === 0xff ? 'image/jpeg' : 'image/png';
  return { type, data: b64 };
}

export async function makeLogo(id: string, name: string, color: number, force = false) {
  let image: { type: string; data: string } | null = null;
  try {
    image = await drawn(name);
  } catch {}
  image ??= monogram(name, color);
  if (!force && (await getState()).folders.find((f) => f.id === id)?.logo) return; // someone uploaded one meanwhile
  const doc = await readDoc(`logo-${id}`, () => ({ type: '', data: '' }));
  await writeDoc(`logo-${id}`, image, doc.etag);
  await change((state) => {
    const folder = state.folders.find((f) => f.id === id);
    if (folder && (force || !folder.logo)) {
      folder.logo = Date.now();
      folder.madeLogo = true;
    }
  });
}

// Called after a page is sent: gives up to two clients without a logo one, at most one try a day each.
export async function fillLogos(state?: State) {
  const s = state ?? (await getState());
  // A name on tasks that is a folder's name in other capitals or spacing is that folder, not a new client.
  const key = (n: string) => n.replace(/\s+/g, ' ').trim().toLowerCase();
  const folderKeys = new Set(s.folders.map((f) => key(f.name)));
  const names = new Set([...s.folders.map((f) => f.name), ...s.tasks.map((t) => t.project).filter((p) => p && !folderKeys.has(key(p)))]);
  const wanted = [...names].filter((name) => name !== PARTY).filter((name) => {
    const f = s.folders.find((x) => x.name === name);
    return !f || (!f.logo && !f.party && (!f.logoTry || f.logoTry < Date.now() - 864e5));
  });
  if (!wanted.length) return;
  const picked = await change((state) => {
    const out: { id: string; name: string; color: number }[] = [];
    for (const name of wanted.slice(0, 2)) {
      let f = state.folders.find((x) => x.name === name);
      if (!f) {
        f = { id: randomBytes(6).toString('hex'), name, color: [...name].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 6, party: false, logo: 0 };
        state.folders.push(f);
      }
      if (f.logo || f.party || (f.logoTry && f.logoTry > Date.now() - 864e5)) continue;
      f.logoTry = Date.now();
      out.push({ id: f.id, name: f.name, color: f.color });
    }
    return out;
  });
  await Promise.all(picked.map((p) => makeLogo(p.id, p.name, p.color).catch(() => {})));
}
