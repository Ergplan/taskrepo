import { randomBytes } from 'node:crypto';
import { chatOn, sql } from './chat';
import type { User } from './data';
import { AREAS, PACKS, seedBlocks, seedIssuers } from './pr-seed';
import { typeOf } from './pr-types';
import { JW_LOGO, JW_LOGO_2 } from './pr-logo';
import { Conflict, readDoc, writeDoc } from './store';

// Proposals: a library of standard scope blocks, a letterhead per company that issues proposals, and the
// proposals themselves, each made for one client by ticking blocks. Kept in the same file storage as the tasks
// (two documents: the library with letterheads, blocks and reference counters, and the proposals), so they do
// not depend on the chat database.

export type Fee = {
  kind: 'fixed' | 'free' | 'variable'; // fixed: qty × rate; free: Nil; variable: a share of savings or similar, shown as text
  description: string;
  basis: string;
  qty: number;
  rate: number;
  rateText: string;
  amountText: string;
  gstIncl?: boolean; // the fee already includes GST (the commercial offer says Included, and no GST is added on it)
};
// A work stream inside a block: a title and its points. A block with work streams is drawn as numbered cards.
export type Stream = { title: string; points: string[] };
export type Block = {
  id: string;
  area: string;
  title: string;
  timing: string;
  does: string[]; // what we do; a line may start with **Heading.**
  receives: string; // what the client receives
  fees: Fee[];
  payment: string[]; // milestone lines, "what: share"
  included: string[];
  actuals: string[];
  clientGives: string[];
  streams?: Stream[]; // the scope as work streams; when given, `does` holds plain scope lines (or nothing)
  lead?: string; // one or two sentences under the part's heading on the scope page
  label?: string; // the short name of how it is charged, after PART A: Retainer, Success fee
  sort: number;
};
export type Item = Omit<Block, 'sort' | 'id'> & { blockId: string };
export type Line = { title: string; text: string };
export type Signatory = { role: string; name: string; phone: string; email: string };
export type Issuer = {
  id: string;
  short: string;
  legal: string;
  tagline: string;
  address: string;
  web: string;
  email: string;
  phone?: string; // the office number, for the foot of every page
  accent: string; // hex without #
  logo: string; // data URL, or '' for the name set in type
  refPrefix: string;
  signatories: Signatory[];
  why: Line[];
  terms: Line[];
  references: { category: string; orgs: string }[];
  referencesNote: string;
};
export type Stat = { label: string; value: string; note: string };
export const STATUSES = ['draft', 'sent', 'accepted', 'lost'] as const;
export type Status = (typeof STATUSES)[number];
export type Proposal = {
  id: string;
  ref: string;
  version: number;
  client: string;
  status: Status;
  issuerId: string;
  date: string;
  toName: string;
  attn?: string; // Kind Attn
  toAddress: string;
  subject?: string; // the subject line of the letter
  tag?: string; // a few words for the strip at the top of every page, after the client's name
  keyTerms?: Line[]; // the two or three terms worth showing beside the fees
  type?: string; // the kind of proposal it was started as (see pr-types): retainer, trading, re100
  kind: string; // e.g. Techno-commercial proposal
  title: string;
  titleTail: string; // second half of the title, in the accent colour
  summary: string;
  stats: Stat[];
  salutation: string;
  intro: string;
  background: string;
  items: Item[];
  why: Line[];
  terms: Line[];
  gst: number;
  validity: number;
  createdById: string;
  createdAt: number;
  updatedById: string;
  updatedAt: number;
  taskIds: string[];
};

export class Refused extends Error {}
const newId = () => randomBytes(6).toString('hex');
const str = (v: unknown, max: number) => String(v ?? '').replace(/\r/g, '').trim().slice(0, max);
const num = (v: unknown, max = 1e12) => {
  const n = Number(String(v ?? '').replace(/[, ₹]/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.min(Math.round(n * 100) / 100, max) : 0;
};
const lines = (v: unknown, max = 40, each = 1200) =>
  (Array.isArray(v) ? v : String(v ?? '').split('\n')).map((s) => str(s, each)).filter(Boolean).slice(0, max);

type Lib = { issuers: Issuer[]; blocks: Block[]; counters: Record<string, number>; touched: boolean; imported: boolean; packs?: string[] };
type All = { list: Proposal[] };
const LIB = 'proposals-lib';
const ALL = 'proposals';
const seedLib = (): Lib => ({
  issuers: structuredClone(seedIssuers),
  blocks: seedBlocks.map((b, i) => ({ ...structuredClone(b), id: newId(), sort: i * 10 })),
  counters: {},
  touched: false,
  imported: false,
  packs: [...Object.keys(PACKS), 'logo-2'],
});

// Standard blocks added to the app after a team's library was first saved (the retainers) are put into that library
// once, by pack name. A block the team already has under the same title is left alone.
async function topUp(have: Lib): Promise<Lib | null> {
  const missing = [...Object.keys(PACKS), 'logo-2'].filter((k) => !have.packs?.includes(k));
  if (!missing.length) return null;
  await edit<Lib, void>(LIB, seedLib, (l) => {
    // The letterhead that still carries the first jouleWise wordmark gets the current logo; an uploaded one is kept.
    if (!l.packs?.includes('logo-2')) {
      for (const i of l.issuers) if (i.logo === JW_LOGO) i.logo = JW_LOGO_2;
      l.packs = [...(l.packs ?? []), 'logo-2'];
    }
    for (const k of missing) {
      if (l.packs?.includes(k) || !(k in PACKS)) continue;
      let sort = Math.max(0, ...l.blocks.map((b) => b.sort));
      for (const b of PACKS[k as keyof typeof PACKS]) if (!l.blocks.some((x) => x.title.toLowerCase() === b.title.toLowerCase())) l.blocks.push({ ...structuredClone(b), id: newId(), sort: (sort += 10) });
      l.packs = [...(l.packs ?? []), k];
    }
  });
  return (await readDoc<Lib>(LIB, seedLib)).data;
}

// Read a document, change it, and save it only if nobody saved in between; otherwise read again and retry.
async function edit<T, R>(name: string, empty: () => T, change: (doc: T) => R): Promise<R> {
  for (let tries = 0; ; tries++) {
    const doc = await readDoc<T>(name, empty);
    const data = structuredClone(doc.data);
    const out = change(data);
    try {
      await writeDoc(name, data, doc.etag);
      return out;
    } catch (e) {
      if (!(e instanceof Conflict) || tries >= 6) throw e;
    }
  }
}

// Proposals made in the first hours were kept in the chat database. They are brought over once, when that
// database answers; until then the app runs on the starting library. Tried at most every 30 minutes.
const g = globalThis as unknown as { __prTried?: number };
async function lib(): Promise<Lib> {
  const doc = await readDoc<Lib>(LIB, seedLib);
  if (!doc.data.imported && chatOn && Date.now() - (g.__prTried ?? 0) > 30 * 60_000) {
    g.__prTried = Date.now();
    await importOld().catch((e) => console.error('proposals: the old database is not answering yet', String(e).slice(0, 200)));
    return (await readDoc<Lib>(LIB, seedLib)).data;
  }
  if (doc.etag) return (await topUp(doc.data)) ?? doc.data;
  // First use: save the starting library, then read back whichever copy was saved (another server may have won).
  await edit<Lib, void>(LIB, seedLib, () => {});
  return (await readDoc<Lib>(LIB, seedLib)).data;
}
async function importOld() {
  const db = sql();
  const timeout = new Promise<never>((_, no) => setTimeout(() => no(new Error('timed out')), 6000));
  const tables = await Promise.race([db`select to_regclass('pr_meta') as t`, timeout]);
  if (!tables[0]?.t) {
    await edit<Lib, void>(LIB, seedLib, (l) => { l.imported = true; });
    return;
  }
  const [iss, blk, pro, meta] = await Promise.race([
    Promise.all([db`select data from pr_issuers`, db`select data from pr_blocks`, db`select data from pr_proposals`, db`select k, v from pr_meta`]),
    timeout,
  ]);
  const old = { issuers: iss.map((r) => r.data as Issuer), blocks: blk.map((r) => r.data as Block), proposals: pro.map((r) => r.data as Proposal) };
  await edit<All, void>(ALL, () => ({ list: [] }), (a) => {
    for (const p of old.proposals) if (!a.list.some((x) => x.id === p.id)) a.list.push(p);
  });
  await edit<Lib, void>(LIB, seedLib, (l) => {
    // The library from the old database wins unless someone has already changed the new one.
    if (!l.touched && old.blocks.length) l.blocks = old.blocks;
    if (!l.touched && old.issuers.length) l.issuers = old.issuers;
    for (const r of meta) if (r.k.startsWith('ref:')) l.counters[r.k] = Math.max(l.counters[r.k] ?? 0, Number(r.v) || 0);
    l.imported = true;
  });
}

// ---- reading

const byIssuer = (a: Issuer, b: Issuer) => Number(b.id === 'joulewise') - Number(a.id === 'joulewise');
export async function issuers(): Promise<Issuer[]> {
  return [...(await lib()).issuers].sort(byIssuer);
}
export async function blocks(): Promise<Block[]> {
  return [...(await lib()).blocks].sort((a, b) => AREAS.indexOf(a.area as never) - AREAS.indexOf(b.area as never) || a.sort - b.sort);
}
const all = async () => {
  await lib(); // brings over proposals from the old database first, when that is still to do
  return (await readDoc<All>(ALL, () => ({ list: [] }))).data.list;
};
export async function proposals(client = ''): Promise<Proposal[]> {
  return (await all()).filter((p) => !client || p.client === client).sort((a, b) => b.updatedAt - a.updatedAt);
}
export async function proposal(id: string): Promise<Proposal | null> {
  return (await all()).find((p) => p.id === id) ?? null;
}

// ---- money

export const isAdmin = (me: User) => me.role === 'admin';
export const feeAmount = (f: Fee) => (f.kind === 'fixed' ? Math.round(f.qty * f.rate * 100) / 100 : 0);
export function totals(p: Pick<Proposal, 'items' | 'gst'>) {
  const fees = p.items.flatMap((it) => it.fees);
  const subtotal = fees.reduce((s, f) => s + feeAmount(f), 0);
  // GST is added only on fees that do not already include it.
  const gst = Math.round(fees.filter((f) => !f.gstIncl).reduce((s, f) => s + feeAmount(f), 0) * p.gst) / 100;
  return { subtotal, gst, total: subtotal + gst, unpriced: p.items.reduce((n, it) => n + it.fees.filter((f) => f.kind === 'fixed' && !f.rate).length, 0) };
}
export const rupees = (n: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(n);
// Fee item numbers run through the proposal in order: item i's fees are numbered after all earlier items' fees.
export function feeNumbers(items: Item[]) {
  let n = 0;
  return items.map((it) => it.fees.map(() => ++n));
}

// ---- cleaning what people send

function cleanFee(raw: Record<string, unknown>): Fee {
  const kind = raw.kind === 'free' || raw.kind === 'variable' ? raw.kind : 'fixed';
  return {
    kind,
    description: str(raw.description, 400) || 'Fee',
    basis: str(raw.basis, 60) || (kind === 'free' ? 'Free of cost' : 'Lump sum'),
    qty: kind === 'fixed' ? num(raw.qty, 1e6) : 0,
    rate: kind === 'fixed' ? num(raw.rate) : 0,
    rateText: kind === 'variable' ? str(raw.rateText, 60) : '',
    amountText: kind === 'variable' ? str(raw.amountText, 60) || 'As agreed' : '',
    ...(raw.gstIncl === true || raw.gstIncl === 'on' ? { gstIncl: true } : {}),
  };
}
const cleanStreams = (v: unknown): Stream[] =>
  (Array.isArray(v) ? v : []).slice(0, 12).map((s) => ({ title: str((s as Stream)?.title, 120), points: lines((s as Stream)?.points, 12, 400) })).filter((s) => s.title);

export { parseStreams, streamsText } from './pr-text';
// The "what we do" lines of a block for layouts that have no work-stream cards (the Word file, tasks, plain text).
export const doesLines = (it: Pick<Block, 'does' | 'streams'>) => [...(it.streams ?? []).map((s) => `**${s.title}.** ${s.points.join(' ')}`), ...it.does];
// How a block is charged, in a word or two.
export function chargeLabel(it: Pick<Block, 'fees' | 'label'>) {
  if (it.label) return it.label;
  const f = it.fees[0];
  if (!f) return 'Scope';
  if (f.kind === 'free') return 'Free of cost';
  if (f.kind === 'variable') return /success/i.test(`${f.description} ${f.basis}`) ? 'Success fee' : /saving/i.test(`${f.description} ${f.basis}`) ? 'Share of savings' : 'Variable fee';
  return /month/i.test(f.basis) ? 'Retainer' : 'Fixed fee';
}
function cleanBlockish(raw: Record<string, unknown>) {
  const title = str(raw.title, 120);
  if (title.length < 2) throw new Refused('Give each block a title.');
  const area = str(raw.area, 60);
  return {
    area: area || AREAS[0],
    title,
    timing: str(raw.timing, 80),
    does: lines(raw.does),
    receives: str(raw.receives, 1200),
    fees: (Array.isArray(raw.fees) ? raw.fees : []).slice(0, 12).map((f) => cleanFee((f ?? {}) as Record<string, unknown>)),
    payment: lines(raw.payment, 12, 300),
    included: lines(raw.included, 20, 300),
    actuals: lines(raw.actuals, 20, 300),
    clientGives: lines(raw.clientGives, 12, 300),
    ...(cleanStreams(raw.streams).length ? { streams: cleanStreams(raw.streams) } : {}),
    ...(str(raw.lead, 600) ? { lead: str(raw.lead, 600) } : {}),
    ...(str(raw.label, 40) ? { label: str(raw.label, 40) } : {}),
  };
}
const cleanLines = (v: unknown, max = 20): Line[] =>
  (Array.isArray(v) ? v : []).slice(0, max).map((l) => ({ title: str((l as Line)?.title, 120), text: str((l as Line)?.text, 1200) })).filter((l) => l.title || l.text);

// ---- blocks (admins)

export async function saveBlock(me: User, raw: Record<string, unknown>) {
  if (!isAdmin(me)) throw new Refused('Only an admin can change the block library.');
  await lib();
  const id = str(raw.id, 20);
  const clean = cleanBlockish(raw);
  return edit<Lib, Block>(LIB, seedLib, (l) => {
    const old = id ? l.blocks.find((b) => b.id === id) : undefined;
    if (id && !old) throw new Refused('That block was deleted meanwhile.');
    const block: Block = { ...clean, id: old?.id ?? newId(), sort: old?.sort ?? Math.max(0, ...l.blocks.map((b) => b.sort)) + 10 };
    l.blocks = old ? l.blocks.map((b) => (b.id === id ? block : b)) : [...l.blocks, block];
    l.touched = true;
    return block;
  });
}
export async function deleteBlock(me: User, id: string) {
  if (!isAdmin(me)) throw new Refused('Only an admin can change the block library.');
  await lib();
  await edit<Lib, void>(LIB, seedLib, (l) => {
    l.blocks = l.blocks.filter((b) => b.id !== id);
    l.touched = true;
  });
}

// ---- letterheads (admins)

export async function saveIssuer(me: User, raw: Record<string, unknown>) {
  if (!isAdmin(me)) throw new Refused('Only an admin can change letterheads.');
  const id = str(raw.id, 30);
  const old = (await issuers()).find((i) => i.id === id);
  const legal = str(raw.legal, 120);
  if (!legal) throw new Refused('Give the company name for the letterhead.');
  const logo = str(raw.logo, 400_000);
  if (logo && !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(logo)) throw new Refused('The logo must be a PNG or JPEG image under 300 KB.');
  const accent = str(raw.accent, 7).replace('#', '');
  const issuer: Issuer = {
    id: old?.id ?? (str(raw.short, 30).toLowerCase().replace(/[^a-z0-9]+/g, '-') || newId()) + (old ? '' : `-${newId().slice(0, 4)}`),
    short: str(raw.short, 40) || legal,
    legal,
    tagline: str(raw.tagline, 120),
    address: str(raw.address, 300),
    web: str(raw.web, 80),
    email: str(raw.email, 120),
    phone: str(raw.phone, 40),
    accent: /^[0-9a-fA-F]{6}$/.test(accent) ? accent.toUpperCase() : '178A52',
    logo,
    refPrefix: str(raw.refPrefix, 10).toUpperCase().replace(/[^A-Z0-9]/g, '') || 'PR',
    signatories: (Array.isArray(raw.signatories) ? raw.signatories : []).slice(0, 4)
      .map((s) => ({ role: str((s as Signatory)?.role, 60), name: str((s as Signatory)?.name, 80), phone: str((s as Signatory)?.phone, 40), email: str((s as Signatory)?.email, 120) }))
      .filter((s) => s.name),
    why: cleanLines(raw.why),
    terms: cleanLines(raw.terms),
    references: (Array.isArray(raw.references) ? raw.references : []).slice(0, 12)
      .map((r) => ({ category: str((r as { category: string })?.category, 100), orgs: str((r as { orgs: string })?.orgs, 600) }))
      .filter((r) => r.category || r.orgs),
    referencesNote: str(raw.referencesNote, 600),
  };
  await edit<Lib, void>(LIB, seedLib, (l) => {
    l.issuers = l.issuers.some((i) => i.id === issuer.id) ? l.issuers.map((i) => (i.id === issuer.id ? issuer : i)) : [...l.issuers, issuer];
    l.touched = true;
  });
  return issuer;
}

// ---- proposals (the whole team)

const fy = (date: string) => {
  const [y, m] = date.split('-').map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
};
const initials = (name: string) => name.replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 4).toUpperCase() || 'CL';

export async function createProposal(me: User, client: string, issuerId: string, today: string, blockIds: string[] = [], typeId = '') {
  const type = typeOf(typeId);
  const issuer = (await issuers()).find((i) => i.id === issuerId);
  if (!issuer) throw new Refused('Choose whose letterhead the proposal goes on.');
  if (!client) throw new Refused('Choose the client.');
  const key = `ref:${issuer.refPrefix}:${fy(today)}`;
  const n = await edit<Lib, number>(LIB, seedLib, (l) => (l.counters[key] = (l.counters[key] ?? 0) + 1));
  const chosen = (await blocks()).filter((b) => blockIds.includes(b.id));
  const p: Proposal = {
    id: newId(),
    ref: `${issuer.refPrefix}/${initials(client)}/${fy(today)}/${String(n).padStart(3, '0')}`,
    version: 1,
    client,
    status: 'draft',
    issuerId: issuer.id,
    date: today,
    toName: client,
    toAddress: '',
    ...(type ? { type: type.id } : {}),
    kind: type?.kind ?? 'Techno-commercial proposal',
    title: chosen.length ? chosen.map((b) => b.title).slice(0, 3).join(', ') : 'Proposal',
    titleTail: '',
    summary: '',
    stats: [],
    salutation: 'Dear Sir,',
    intro: type?.intro ?? `With reference to our discussions, we are pleased to submit our techno-commercial offer for the work set out below.`,
    background: '',
    items: chosen.map(itemOf),
    why: type ? [] : issuer.why,
    terms: type ? type.terms : issuer.terms,
    ...(type ? { keyTerms: type.keyTerms } : {}),
    gst: 18,
    validity: 30,
    createdById: me.id,
    createdAt: Date.now(),
    updatedById: me.id,
    updatedAt: Date.now(),
    taskIds: [],
  };
  await put(p, true);
  return p;
}
export const itemOf = (b: Block): Item => {
  const { sort: _s, id, ...rest } = b;
  return { ...structuredClone(rest), blockId: id };
};

// A new proposal is added; a changed one replaces the saved copy, unless it was deleted meanwhile.
async function put(p: Proposal, isNew = false) {
  await edit<All, void>(ALL, () => ({ list: [] }), (a) => {
    if (isNew) a.list.push(p);
    else if (!a.list.some((x) => x.id === p.id)) throw new Refused('That proposal was deleted.');
    else a.list = a.list.map((x) => (x.id === p.id ? p : x));
  });
}

export async function saveProposal(me: User, raw: Record<string, unknown>) {
  const old = await proposal(str(raw.id, 20));
  if (!old) throw new Refused('That proposal was deleted.');
  const ids = new Set((await issuers()).map((i) => i.id));
  const issuerId = str(raw.issuerId, 30);
  const status = STATUSES.includes(raw.status as Status) ? (raw.status as Status) : old.status;
  const p: Proposal = {
    ...old,
    issuerId: ids.has(issuerId) ? issuerId : old.issuerId,
    status,
    date: /^\d{4}-\d{2}-\d{2}$/.test(str(raw.date, 10)) ? str(raw.date, 10) : old.date,
    toName: str(raw.toName, 200),
    attn: str(raw.attn, 120),
    toAddress: str(raw.toAddress, 400),
    subject: str(raw.subject, 300),
    tag: str(raw.tag, 60),
    keyTerms: cleanLines(raw.keyTerms, 4),
    kind: str(raw.kind, 60),
    title: str(raw.title, 200) || 'Proposal',
    titleTail: str(raw.titleTail, 200),
    summary: str(raw.summary, 1200),
    stats: (Array.isArray(raw.stats) ? raw.stats : []).slice(0, 4)
      .map((s) => ({ label: str((s as Stat)?.label, 40), value: str((s as Stat)?.value, 30), note: str((s as Stat)?.note, 80) }))
      .filter((s) => s.label || s.value),
    salutation: str(raw.salutation, 60),
    intro: str(raw.intro, 4000),
    background: str(raw.background, 8000),
    items: (Array.isArray(raw.items) ? raw.items : []).slice(0, 40).map((it) => ({ ...cleanBlockish((it ?? {}) as Record<string, unknown>), blockId: str((it as Item)?.blockId, 20) })),
    why: cleanLines(raw.why),
    terms: cleanLines(raw.terms),
    gst: Math.min(num(raw.gst, 100), 100),
    validity: Math.min(Math.round(num(raw.validity, 365)), 365) || 30,
    updatedById: me.id,
    updatedAt: Date.now(),
  };
  await put(p);
  return p;
}

// A new version keeps the reference and copies everything; the old version stays as it was.
export async function newVersion(me: User, id: string) {
  const old = await proposal(id);
  if (!old) throw new Refused('That proposal was deleted.');
  const all = await proposals(old.client);
  const top = Math.max(...all.filter((p) => p.ref === old.ref).map((p) => p.version));
  const p: Proposal = { ...structuredClone(old), id: newId(), version: top + 1, status: 'draft', createdById: me.id, createdAt: Date.now(), updatedById: me.id, updatedAt: Date.now(), taskIds: [] };
  await put(p, true);
  return p;
}

export async function deleteProposal(me: User, id: string) {
  const p = await proposal(id);
  if (!p) return;
  if (p.createdById !== me.id && !isAdmin(me)) throw new Refused('Only the person who made this proposal, or an admin, can delete it.');
  await edit<All, void>(ALL, () => ({ list: [] }), (a) => {
    a.list = a.list.filter((x) => x.id !== id);
  });
}

export async function setTasks(id: string, taskIds: string[]) {
  const p = await proposal(id);
  if (!p) return;
  await put({ ...p, taskIds: [...p.taskIds, ...taskIds] });
}

// Text with {client} filled in.
export const fill = (text: string, client: string) => text.replace(/\{client\}/g, client);
