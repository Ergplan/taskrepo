import { randomBytes } from 'node:crypto';
import { sql } from './chat';
import type { User } from './data';
import { AREAS, seedBlocks, seedIssuers } from './pr-seed';

// Proposals: a library of standard scope blocks, a letterhead per company that issues proposals, and the
// proposals themselves, each made for one client by ticking blocks. Kept in Postgres next to the chat.

export type Fee = {
  kind: 'fixed' | 'free' | 'variable'; // fixed: qty × rate; free: Nil; variable: a share of savings or similar, shown as text
  description: string;
  basis: string;
  qty: number;
  rate: number;
  rateText: string;
  amountText: string;
};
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
  toAddress: string;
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

const g = globalThis as unknown as { __prReady?: Promise<void> };
export function ready() {
  return (g.__prReady ??= setUp().catch((e) => {
    g.__prReady = undefined;
    throw e;
  }));
}

async function setUp() {
  const db = sql();
  await db`create table if not exists pr_issuers (id text primary key, data jsonb not null, at bigint not null)`;
  await db`create table if not exists pr_blocks (id text primary key, data jsonb not null, at bigint not null)`;
  await db`create table if not exists pr_proposals (id text primary key, client text not null, data jsonb not null, at bigint not null)`;
  await db`create table if not exists pr_meta (k text primary key, v text not null)`;
  await db.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(4209)`;
    if ((await tx`select 1 from pr_meta where k = 'seeded'`).length) return;
    const now = Date.now();
    for (const issuer of seedIssuers) await tx`insert into pr_issuers ${tx({ id: issuer.id, data: tx.json(issuer as never), at: now })} on conflict do nothing`;
    for (const [i, b] of seedBlocks.entries()) {
      const block: Block = { ...b, id: newId(), sort: i * 10 };
      await tx`insert into pr_blocks ${tx({ id: block.id, data: tx.json(block as never), at: now })}`;
    }
    await tx`insert into pr_meta values ('seeded', '1')`;
  });
}

// ---- reading

export async function issuers(): Promise<Issuer[]> {
  await ready();
  const rows = await sql()`select data from pr_issuers order by (id = 'joulewise') desc, at, id`;
  return rows.map((r) => r.data as Issuer);
}
export async function blocks(): Promise<Block[]> {
  await ready();
  const rows = await sql()`select data from pr_blocks`;
  return rows.map((r) => r.data as Block).sort((a, b) => AREAS.indexOf(a.area as never) - AREAS.indexOf(b.area as never) || a.sort - b.sort);
}
export async function proposals(client = ''): Promise<Proposal[]> {
  await ready();
  const rows = client ? await sql()`select data from pr_proposals where client = ${client} order by at desc` : await sql()`select data from pr_proposals order by at desc`;
  return rows.map((r) => r.data as Proposal);
}
export async function proposal(id: string): Promise<Proposal | null> {
  await ready();
  const rows = await sql()`select data from pr_proposals where id = ${id}`;
  return (rows[0]?.data as Proposal) ?? null;
}

// ---- money

export const isAdmin = (me: User) => me.role === 'admin';
export const feeAmount = (f: Fee) => (f.kind === 'fixed' ? Math.round(f.qty * f.rate * 100) / 100 : 0);
export function totals(p: Pick<Proposal, 'items' | 'gst'>) {
  const subtotal = p.items.reduce((sum, it) => sum + it.fees.reduce((s, f) => s + feeAmount(f), 0), 0);
  const gst = Math.round(subtotal * p.gst) / 100;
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
  };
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
  };
}
const cleanLines = (v: unknown, max = 20): Line[] =>
  (Array.isArray(v) ? v : []).slice(0, max).map((l) => ({ title: str((l as Line)?.title, 120), text: str((l as Line)?.text, 1200) })).filter((l) => l.title || l.text);

// ---- blocks (admins)

export async function saveBlock(me: User, raw: Record<string, unknown>) {
  if (!isAdmin(me)) throw new Refused('Only an admin can change the block library.');
  await ready();
  const id = str(raw.id, 20);
  const old = id ? (await sql()`select data from pr_blocks where id = ${id}`)[0]?.data as Block | undefined : undefined;
  if (id && !old) throw new Refused('That block was deleted meanwhile.');
  const all = await blocks();
  const block: Block = { ...cleanBlockish(raw), id: old?.id ?? newId(), sort: old?.sort ?? Math.max(0, ...all.map((b) => b.sort)) + 10 };
  await sql()`insert into pr_blocks ${sql()({ id: block.id, data: sql().json(block as never), at: Date.now() })} on conflict (id) do update set data = excluded.data, at = excluded.at`;
  return block;
}
export async function deleteBlock(me: User, id: string) {
  if (!isAdmin(me)) throw new Refused('Only an admin can change the block library.');
  await ready();
  await sql()`delete from pr_blocks where id = ${id}`;
}

// ---- letterheads (admins)

export async function saveIssuer(me: User, raw: Record<string, unknown>) {
  if (!isAdmin(me)) throw new Refused('Only an admin can change letterheads.');
  await ready();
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
  await sql()`insert into pr_issuers ${sql()({ id: issuer.id, data: sql().json(issuer as never), at: Date.now() })} on conflict (id) do update set data = excluded.data`;
  return issuer;
}

// ---- proposals (the whole team)

const fy = (date: string) => {
  const [y, m] = date.split('-').map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
};
const initials = (name: string) => name.replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 4).toUpperCase() || 'CL';

export async function createProposal(me: User, client: string, issuerId: string, today: string, blockIds: string[] = []) {
  await ready();
  const issuer = (await issuers()).find((i) => i.id === issuerId);
  if (!issuer) throw new Refused('Choose whose letterhead the proposal goes on.');
  if (!client) throw new Refused('Choose the client.');
  const db = sql();
  const n = await db.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(4210)`;
    const key = `ref:${issuer.refPrefix}:${fy(today)}`;
    const row = await tx`insert into pr_meta values (${key}, '1') on conflict (k) do update set v = (pr_meta.v::int + 1)::text returning v`;
    return Number(row[0].v);
  });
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
    kind: 'Techno-commercial proposal',
    title: chosen.length ? chosen.map((b) => b.title).slice(0, 3).join(', ') : 'Proposal',
    titleTail: '',
    summary: '',
    stats: [],
    salutation: 'Dear Sir,',
    intro: `With reference to our discussions, we are pleased to submit our techno-commercial offer for the work set out below.`,
    background: '',
    items: chosen.map(itemOf),
    why: issuer.why,
    terms: issuer.terms,
    gst: 18,
    validity: 30,
    createdById: me.id,
    createdAt: Date.now(),
    updatedById: me.id,
    updatedAt: Date.now(),
    taskIds: [],
  };
  await put(p);
  return p;
}
export const itemOf = (b: Block): Item => {
  const { sort: _s, id, ...rest } = b;
  return { ...structuredClone(rest), blockId: id };
};

async function put(p: Proposal) {
  await sql()`insert into pr_proposals ${sql()({ id: p.id, client: p.client, data: sql().json(p as never), at: p.updatedAt })} on conflict (id) do update set data = excluded.data, client = excluded.client, at = excluded.at`;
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
    toAddress: str(raw.toAddress, 400),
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
  await put(p);
  return p;
}

export async function deleteProposal(me: User, id: string) {
  const p = await proposal(id);
  if (!p) return;
  if (p.createdById !== me.id && !isAdmin(me)) throw new Refused('Only the person who made this proposal, or an admin, can delete it.');
  await sql()`delete from pr_proposals where id = ${id}`;
}

export async function setTasks(id: string, taskIds: string[]) {
  const p = await proposal(id);
  if (!p) return;
  await put({ ...p, taskIds: [...p.taskIds, ...taskIds] });
}

// Text with {client} filled in.
export const fill = (text: string, client: string) => text.replace(/\{client\}/g, client);
