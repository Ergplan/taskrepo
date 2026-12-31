import { randomBytes } from 'node:crypto';
import satyaPlanData from './satya-plan.json';
import type { State, User } from './data';
import { Conflict, readDoc, writeDoc } from './store';
import type { Design } from './studio';

// Project sites: one page per project where its own team plans and runs the work.
// Only the people on a project (its lead, its members, the client's own people an admin added, and admins) can open it.
// Everything about a project lives in one stored document ("sites"), apart from the client's people, who sign in like
// everyone else and so live with the other sign-ins (State.staff).

export class Refused extends Error {}
const newId = () => randomBytes(6).toString('hex');

export type Stream = { id: string; no: number; part: string; title: string; note: string };
// auto: progress follows the activity's tasks (closed of all) until someone sets it by hand.
// base: the dates frozen when the lead set the baseline, to measure slippage against. afterId: the activity this one waits for.
export type Activity = { id: string; streamId: string; title: string; start: string; end: string; ownerId: string; progress: number; auto: boolean; note: string; base?: { start: string; end: string }; afterId?: string };
export type KeyDate = { id: string; title: string; date: string; streamId: string; doneAt: number };
// On a team board, Claude can be asked into a master task's thread: its note is marked `ai`, says who asked, and may carry
// ideas for sub-tasks that anyone on the project can take up.
export type Idea = { id: string; title: string; why: string; takenAs?: string };
export type Note = { id: string; byId: string; text: string; at: number; ai?: boolean; askedById?: string; ideas?: Idea[] };
export type STask = {
  id: string; streamId: string; actId: string; title: string; details: string; assigneeId: string; createdById: string;
  priority: 'high' | 'normal' | 'low'; due: string; status: 'open' | 'closed'; createdAt: number; closedAt: number; closedById: string; update: string; comments: Note[];
  parentId?: string; // on a team board: the master task this sub-task belongs to
};
export type Entry = { id: string; at: number; byId: string; text: string };
// A file kept in the project's folder on Google Drive. `taskId` and `actId` say what it is attached to, if anything.
export type SFile = { shared?: boolean; id: string; driveId: string; link: string; name: string; type: string; size: number; streamId: string; actId: string; taskId: string; byId: string; at: number };
// An upload under way: `session` is the address Drive gave for the file's bytes. It never leaves the server.
export type Pending = { id: string; session: string; name: string; type: string; size: number; streamId: string; actId: string; taskId: string; byId: string; at: number };
// A table of facts a work stream keeps: vendors compared, lenders approached, a daily site log and so on.
export type Row = { id: string; cells: string[]; byId: string; at: number };
export type Table = { id: string; streamId: string; title: string; cols: string[]; rows: Row[] };
export type Site = {
  id: string; slug: string; name: string; client: string; place: string; about: string; leadId: string; memberIds: string[];
  start: string; end: string; streams: Stream[]; acts: Activity[]; dates: KeyDate[]; tasks: STask[]; log: Entry[]; createdAt: number;
  kind?: 'open'; // a team board: no plan to keep; anyone on it starts master tasks and hands out sub-tasks
  files?: SFile[]; pending?: Pending[]; folders?: { root: string; streams: Record<string, string> }; tables?: Table[]; designs?: Design[]; baseAt?: number; baseById?: string; reminded?: Record<string, string>; // reminded: the day each person last got the morning email
};
type All = { sites: Site[]; seeded: string[] };
export type Seat = 'admin' | 'lead' | 'member' | 'client' | 'none';

const NAME = 'sites';
const empty = (): All => ({ sites: [], seeded: [] });

// ---- dates (YYYY-MM-DD, compared as plain text; day numbers for drawing)
export const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
export const dayNo = (s: string) => Math.round(Date.parse(`${s}T00:00:00Z`) / 864e5);
export const dayOf = (n: number) => new Date(n * 864e5).toISOString().slice(0, 10);
export const addMonths = (s: string, n: number) => {
  const d = new Date(`${s}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d.toISOString().slice(0, 10);
};
export const longDate = (s: string) => (isDate(s) ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${s}T00:00:00Z`)) : '');

// ---- the two projects the app starts with, from the Satya Renewables proposal and the Stellar agreement
type Seed = { key: string; name: string; slug: string; place: string; about: string; start: string; end: string; lead: string; streams: [string, string, string[]][]; dates: [string, string][] };
const SEEDS: Seed[] = [
  {
    key: 'satya', name: 'Satya Renewables', slug: 'satya-renewables', place: 'Jhansi, Uttar Pradesh', lead: 'ajeet',
    about: '130 MW AC solar park at Jhansi. An energy advisory retainer for 12 months in four work streams, and a success fee for sale of power.',
    start: '2026-12-28', end: '2027-12-27',
    streams: [
      ['A', 'Procurement, design vetting and PMC', ['Selection of the EPC contractor, solar modules and inverters against market benchmark rates', 'PVsyst analysis of the plant\'s energy generation', 'Vetting of the plant design submitted by the EPC contractor', 'Project management consultancy (PMC) during construction, until commissioning']],
      ['A', 'Debt syndication', ['Bankable detailed project report (DPR) with a detailed financial model', 'Loan application filed with multiple lending agencies']],
      ['A', 'C&I proposals for solar and BESS', ['Landed cost of power in Uttar Pradesh for industrial clients', 'Proposals for solar and BESS for C&I supply', 'Proposals sent to industrial clients']],
      ['A', 'BESS selection', ['BESS analysis for the project', 'Selection of the battery energy storage system (BESS)', 'Memorandum of understanding (MoU) with the BESS supplier']],
      ['B', 'Sale of power', ['Legal advice for drafting the power purchase agreement (PPA)', 'Legal advice for drafting the shareholders\' agreement (SHA)', 'Signing of the PPA']],
    ],
    dates: [['Engagement starts', '2026-12-28'], ['Retainer term of 12 months ends', '2027-12-27']],
  },
  {
    key: 'stellar', name: 'Stellar Campa', slug: 'stellar-campa', place: 'Gujarat', lead: '',
    about: 'Consultancy and energy optimisation services for Stellar Manufacturers Private Limited at its factory in Gujarat, on a share of verified savings.',
    start: '2026-12-15', end: '',
    streams: [
      ['', 'Metering and SLDC compliance', ['ABT meter and DCU installation', 'Data logger installation', 'SLDC compliance']],
      ['', 'ergOS deployment and monitoring', ['Data logging and digital energy monitoring', 'Deployment of the Energy Optimisation System (ergOS) at the factory', 'Continuous monitoring, reporting and optimisation', 'Monthly savings measurement against the DISCOM baseline']],
      ['', 'Power trading', ['Open access processing, NOAR registration and power exchange membership', 'Energy trading and power exchange optimisation through ergOS']],
      ['', 'Demand side management', ['Load shifting and scheduling of loads against time-of-day tariffs and exchange prices', 'Peak demand and contract demand optimisation', 'Power factor improvement']],
      ['', 'Renewable energy transition', ['Open access', 'Rooftop solar']],
      ['', 'Heat audit', ['Heat audit of the factory\'s thermal processes and utilities', 'Feasibility of a concentrated solar plant and heat pumps']],
    ],
    dates: [['Agreement effective', '2026-12-15']],
  },
];
function fromSeed(s: Seed, state: State): Site {
  const named = s.lead ? state.users.filter((u) => u.active && u.name.trim().toLowerCase().split(/\s+/)[0] === s.lead) : [];
  const streams: Stream[] = s.streams.map(([part, title], i) => ({ id: newId(), no: i + 1, part, title, note: '' }));
  return {
    id: newId(), slug: s.slug, name: s.name, client: s.name, place: s.place, about: s.about, leadId: named.length === 1 ? named[0].id : '', memberIds: [],
    start: s.start, end: s.end, streams,
    acts: s.streams.flatMap(([, , acts], i) => acts.map((title): Activity => ({ id: newId(), streamId: streams[i].id, title, start: '', end: '', ownerId: '', progress: 0, auto: true, note: '' }))),
    dates: s.dates.map(([title, date]) => ({ id: newId(), title, date, streamId: '', doneAt: 0 })),
    tasks: [], log: [], createdAt: Date.now(),
  };
}

// Starter tables for Satya's work streams, by the stream's place in the proposal.
const SATYA_TABLES: [number, string, string[]][] = [
  [1, 'Vendor comparison', ['Vendor', 'Item', 'Quoted rate', 'Benchmark rate', 'Remarks', 'Status']],
  [1, 'Daily site log', ['Date', 'Progress today', 'Issues', 'Next step']],
  [2, 'Lenders', ['Lender', 'Applied on', 'Amount', 'Status', 'Next step']],
  [3, 'C&I prospects', ['Client', 'Load or capacity', 'Proposal sent on', 'Status', 'Next step']],
  [4, 'BESS shortlist', ['Supplier', 'Model', 'Capacity', 'Price', 'Remarks', 'Status']],
];
function satyaTables(site: Site) {
  for (const [no, title, cols] of SATYA_TABLES) {
    const stream = site.streams.find((s) => s.no === no);
    if (!stream || (site.tables ?? []).some((t) => t.streamId === stream.id && t.title === title)) continue;
    site.tables = [...(site.tables ?? []), { id: newId(), streamId: stream.id, title, cols, rows: [] }];
  }
}

// The Satya project as it stood on the live site followed the proposal of 24 December 2026. The term sheet of
// 29 December changed the work: 140 MW AC, a start on 1 January 2027, three retainer work streams, sale of power paid on
// five milestones, and loan advisory and private equity moved to a second phase on request. This brings that one project
// in line and loads the first plan of dates, once. It only fills what is empty: dates, owners, notes or activities that
// someone has already set are left exactly as they are, and nothing is removed.
const PLAN_BEFORE = Date.UTC(2026, 11, 30, 12); // only the project that existed before this plan was written
type PlanAct = { ref: string; title: string; start: string; end: string; after: string; out: string };
type PlanStream = { title: string; was?: string; part: string; note: string; acts: PlanAct[] };
export function satyaPlan(site: Site) {
  const plan = satyaPlanData as unknown as { about: string; start: string; end: string; basis: string; fees: string; streams: PlanStream[]; dates: [string, string, string][] };
  if (site.start === '2026-12-28') site.start = plan.start;
  if (site.end === '2027-12-27') site.end = plan.end;
  if (site.about.startsWith('130 MW AC solar park')) site.about = plan.about;
  const byRef = new Map<string, Activity>();
  const streams: Stream[] = [], acts: Activity[] = [];
  for (const p of plan.streams) {
    let s = site.streams.find((x) => x.title === p.title || (!!p.was && x.title === p.was));
    if (!s) s = { id: newId(), no: 0, part: p.part, title: p.title, note: '' };
    s.title = p.title; s.part = p.part;
    if (!s.note && p.note) s.note = p.note;
    streams.push(s);
    for (const a of p.acts) {
      let x = site.acts.find((y) => y.streamId === s.id && y.title === a.title);
      if (!x) x = { id: newId(), streamId: s.id, title: a.title, start: '', end: '', ownerId: '', progress: 0, auto: true, note: '' };
      if (!x.start && !x.end && a.start) { x.start = a.start; x.end = a.end; }
      if (!x.note) x.note = `Deliverable: ${a.out}`;
      byRef.set(a.ref, x); acts.push(x);
    }
    acts.push(...site.acts.filter((y) => y.streamId === s.id && !acts.includes(y))); // activities the team added stay, after the planned ones
  }
  for (const s of site.streams) if (!streams.includes(s)) { streams.push(s); acts.push(...site.acts.filter((y) => y.streamId === s.id)); }
  streams.forEach((s, i) => (s.no = i + 1));
  site.streams = streams; site.acts = acts;
  for (const p of plan.streams) for (const a of p.acts) {
    const x = byRef.get(a.ref), before = byRef.get(a.after);
    if (x && before && !x.afterId && before.afterId !== x.id) x.afterId = before.id;
  }
  for (const [title, date, was] of plan.dates) {
    const old = was ? site.dates.find((d) => d.title === was) : undefined;
    if (old) { old.title = title; if (!old.doneAt) old.date = date; }
    else if (!site.dates.some((d) => d.title === title)) site.dates.push({ id: newId(), title, date, streamId: '', doneAt: 0 });
  }
  const x = site as Site & { fees?: { note: string } };
  if (x.fees?.note.startsWith('From the proposal of 24 December 2026')) x.fees.note = plan.fees;
  site.log.unshift({ id: newId(), at: Date.now(), byId: '', text: 'The plan was brought in line with the signed term sheet of 29 December 2026 and a first set of dates was loaded. Dates and owners are for the lead to confirm.' });
}

// ---- storage. The left menu reads a copy up to 20 seconds old; a project page always reads storage.
type Memo = { data: All; at: number } | null;
const shared = globalThis as unknown as { __jwSites?: Memo };
async function read(): Promise<All> {
  const doc = await readDoc<All>(NAME, empty);
  doc.data.seeded ??= [];
  shared.__jwSites = { data: doc.data, at: Date.now() };
  return doc.data;
}
export async function menuSites(): Promise<Site[]> {
  const memo = shared.__jwSites;
  return (memo && Date.now() - memo.at < 20e3 ? memo.data : await read()).sites;
}
async function edit<R>(change: (all: All) => R): Promise<R> {
  for (let tries = 0; ; tries++) {
    const doc = await readDoc<All>(NAME, empty);
    const data = structuredClone(doc.data);
    data.seeded ??= [];
    const out = change(data);
    try {
      await writeDoc(NAME, data, doc.etag);
      shared.__jwSites = { data, at: Date.now() };
      return out;
    } catch (e) {
      if (!(e instanceof Conflict) || tries >= 6) throw e;
    }
  }
}
// Every project, adding the starting two the first time the Projects page is opened.
export async function allSites(state: State): Promise<Site[]> {
  const all = await read();
  const missing = [...SEEDS.map((s) => s.key), 'satya-tables', 'fee-notes', 'satya-plan-1', 'ergos-next'].filter((k) => !all.seeded.includes(k));
  if (!missing.length) return all.sites;
  return edit((doc) => {
    for (const s of SEEDS) {
      if (doc.seeded.includes(s.key)) continue;
      doc.seeded.push(s.key);
      if (!doc.sites.some((x) => x.slug === s.slug)) doc.sites.push(fromSeed(s, state));
    }
    if (!doc.seeded.includes('ergos-next')) {
      doc.seeded.push('ergos-next');
      if (!doc.sites.some((x) => x.slug === 'ergos-next-level')) {
        doc.sites.push({
          id: newId(), slug: 'ergos-next-level', name: 'ergOS Next Level', client: 'jouleWise', place: '', kind: 'open', leadId: '', memberIds: [],
          about: 'Making ergOS better. Anyone on the project starts a master task for an improvement, breaks it into sub-tasks for other people, and the discussion runs under it.',
          start: '2026-12-31', end: '', streams: [], acts: [], dates: [], tasks: [], createdAt: Date.now(),
          log: [{ id: newId(), at: Date.now(), byId: '', text: 'Project set up as a team board. An admin adds the people under People.' }],
        });
      }
    }
    if (!doc.seeded.includes('fee-notes')) {
      doc.seeded.push('fee-notes');
      const terms: Record<string, string> = {
        'satya-renewables': 'From the proposal of 24 December 2026: retainer of ₹3 lakh a month plus GST for 12 months, invoiced in advance on the 1st of every month and payable within 7 days. Success fee of ₹9 lakh per MW DC including GST, invoiced on signing of each PPA on the MW DC it covers, payable within 7 days. Travel and stay outside Delhi at actuals; liaisoning cost excluded.',
        'stellar-campa': 'From the agreement of 15 December 2026: consulting fee of ₹10,00,000 a month excluding GST for the first three months. Success fee of 31% of verified energy cost savings for the first 30 months from the savings start date, invoiced monthly and payable within 15 working days. ABT meter, data logger, statutory fees, and travel and lodging from Delhi to Ahmedabad at actuals.',
      };
      for (const s of doc.sites) {
        const x = s as Site & { fees?: { note: string; invoices: unknown[] } };
        if (terms[s.slug] && !x.fees) x.fees = { note: terms[s.slug], invoices: [] };
      }
    }
    if (!doc.seeded.includes('satya-tables')) {
      doc.seeded.push('satya-tables');
      const satya = doc.sites.find((x) => x.slug === 'satya-renewables');
      if (satya) satyaTables(satya);
    }
    if (!doc.seeded.includes('satya-plan-1')) {
      doc.seeded.push('satya-plan-1');
      const satya = doc.sites.find((x) => x.slug === 'satya-renewables');
      if (satya && satya.createdAt < PLAN_BEFORE) satyaPlan(satya);
    }
    return doc.sites;
  });
}

// Records that these people got today's morning email, so a second run the same day sends nothing.
export async function markReminded(siteId: string, userIds: string[], day: string) {
  await edit((all) => {
    const site = all.sites.find((s) => s.id === siteId);
    if (site) site.reminded = { ...Object.fromEntries(Object.entries(site.reminded ?? {}).filter(([, d]) => d === day)), ...Object.fromEntries(userIds.map((u) => [u, day])) };
  });
}

// ---- who may do what
export function seatOf(site: Site, who: User, state: State): Seat {
  const team = state.users.find((u) => u.id === who.id);
  if (team) {
    if (!team.active) return 'none';
    if (team.role === 'admin') return 'admin';
    if (site.leadId === team.id) return 'lead';
    return site.memberIds.includes(team.id) ? 'member' : 'none';
  }
  const staff = state.staff.find((u) => u.id === who.id);
  return staff && staff.active && staff.site === site.id ? 'client' : 'none';
}
export const runs = (seat: Seat) => seat === 'admin' || seat === 'lead'; // sets up the plan and the people
export const works = (seat: Seat) => runs(seat) || seat === 'member'; // adds and does tasks
// The jouleWise people on a project: its lead first, then its members by name. Deactivated people stay listed where they still hold work.
export function crew(site: Site, state: State): User[] {
  const ids = [site.leadId, ...site.memberIds].filter(Boolean);
  const list = [...new Set(ids)].map((id) => state.users.find((u) => u.id === id)).filter((u): u is User => !!u);
  return [...list.filter((u) => u.id === site.leadId), ...list.filter((u) => u.id !== site.leadId).sort((a, b) => a.name.localeCompare(b.name))];
}
export const staffOf = (site: Site, state: State) => state.staff.filter((u) => u.site === site.id).sort((a, b) => a.name.localeCompare(b.name));
export async function sitesFor(who: User, state: State, list?: Site[]) {
  return (list ?? (await allSites(state))).filter((s) => seatOf(s, who, state) !== 'none').sort((a, b) => a.name.localeCompare(b.name));
}
export async function openSite(slug: string, who: User, state: State): Promise<{ site: Site; seat: Seat } | null> {
  const site = (await allSites(state)).find((s) => s.slug === slug);
  if (!site) return null;
  const seat = seatOf(site, who, state);
  return seat === 'none' ? null : { site, seat };
}

// ---- what the plan says
export function progressOf(site: Site, a: Activity) {
  if (!a.auto) return a.progress;
  const mine = site.tasks.filter((t) => t.actId === a.id);
  return mine.length ? Math.round((100 * mine.filter((t) => t.status === 'closed').length) / mine.length) : 0;
}
export type ActState = 'done' | 'late' | 'running' | 'ahead' | 'unset';
export function actState(site: Site, a: Activity, today: string): ActState {
  if (progressOf(site, a) >= 100) return 'done';
  if (!a.start || !a.end) return 'unset';
  if (a.end < today) return 'late';
  return a.start <= today ? 'running' : 'ahead';
}
// Days the activity now ends after (positive) or before (negative) its baseline end; null when there is nothing to compare.
export const slipOf = (a: Activity) => (a.base && a.end ? dayNo(a.end) - dayNo(a.base.end) : null);
// The activity this one waits for, when this one is planned to start before that one ends.
export function clashOf(site: Site, a: Activity) {
  const before = a.afterId ? site.acts.find((x) => x.id === a.afterId) : undefined;
  return before && before.end && a.start && a.start <= before.end ? before : undefined;
}
export const ACT_LABEL: Record<ActState, string> = { done: 'Done', late: 'Late', running: 'Under way', ahead: 'Not started', unset: 'No dates yet' };
export function summary(site: Site, today: string) {
  const acts = site.acts;
  const open = site.tasks.filter((t) => t.status === 'open');
  const next = site.dates.filter((d) => !d.doneAt && d.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
  return {
    percent: acts.length ? Math.round(acts.reduce((n, a) => n + progressOf(site, a), 0) / acts.length) : 0,
    acts: acts.length, done: acts.filter((a) => actState(site, a, today) === 'done').length,
    lateActs: acts.filter((a) => actState(site, a, today) === 'late'),
    unset: acts.filter((a) => !a.start || !a.end).length,
    open: open.length, lateTasks: open.filter((t) => t.due && t.due < today),
    missedDates: site.dates.filter((d) => !d.doneAt && d.date < today), next,
    slipped: acts.filter((a) => (slipOf(a) ?? 0) > 0 && progressOf(site, a) < 100), clashes: acts.filter((a) => clashOf(site, a)),
  };
}
// The span the Gantt chart draws: whole months, from the earliest date to the latest (a year from the start when nothing ends later).
export function span(site: Site) {
  const all = [site.start, site.end, ...site.acts.flatMap((a) => [a.start, a.end]), ...site.dates.map((d) => d.date), ...site.tasks.map((t) => t.due)].filter(isDate).sort();
  const first = all[0] ?? new Date().toISOString().slice(0, 10);
  const last = [all[all.length - 1] ?? first, site.end || addMonths(site.start || first, 12)].sort()[1];
  const from = `${first.slice(0, 7)}-01`;
  const to = dayOf(dayNo(addMonths(`${last.slice(0, 7)}-01`, 1)) - 1);
  const months: { key: string; label: string; from: number; days: number }[] = [];
  for (let m = from; m <= to && months.length < 60; m = addMonths(m, 1)) {
    const end = dayNo(addMonths(m, 1));
    months.push({ key: m.slice(0, 7), label: new Intl.DateTimeFormat('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(new Date(`${m}T00:00:00Z`)), from: dayNo(m), days: end - dayNo(m) });
  }
  const start = dayNo(from);
  const days = months.reduce((n, m) => n + m.days, 0);
  const at = (d: string) => Math.max(0, Math.min(100, (100 * (dayNo(d) - start)) / days)); // left edge of the day, in percent
  return { from, to: dayOf(start + days - 1), months, days, at, width: (a: string, b: string) => Math.max(0.6, (100 * (dayNo(b) - dayNo(a) + 1)) / days) };
}
// Load per person per week for the heat map: open tasks due that week plus activities they own that run in it.
export function loadOf(site: Site, people: User[], today: string, weeks = 12) {
  const monday = dayNo(today) - ((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7);
  const first = Math.max(monday, isDate(site.start) ? dayNo(site.start) - ((new Date(`${site.start}T00:00:00Z`).getUTCDay() + 6) % 7) : monday);
  const cols = Array.from({ length: weeks }, (_, i) => ({ from: dayOf(first + 7 * i), to: dayOf(first + 7 * i + 6) }));
  const open = site.tasks.filter((t) => t.status === 'open');
  const rows = people.map((p) => ({
    person: p,
    cells: cols.map((c) => {
      const tasks = open.filter((t) => t.assigneeId === p.id && t.due >= c.from && t.due <= c.to).length;
      const acts = site.acts.filter((a) => a.ownerId === p.id && a.start && a.end && a.start <= c.to && a.end >= c.from && progressOf(site, a) < 100).length;
      return { tasks, acts, n: tasks + acts };
    }),
    late: open.filter((t) => t.assigneeId === p.id && t.due && t.due < cols[0].from).length,
    undated: open.filter((t) => t.assigneeId === p.id && !t.due).length,
  }));
  return { cols, rows, top: Math.max(1, ...rows.flatMap((r) => r.cells.map((c) => c.n))) };
}
// Everything with a date in one month, for the calendar.
export type CalItem = { kind: 'key' | 'start' | 'end' | 'task'; date: string; title: string; streamId: string; id: string; done: boolean; late: boolean };
export function monthOf(site: Site, month: string, today: string) {
  const first = `${month}-01`;
  const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const count = dayNo(addMonths(first, 1)) - dayNo(first);
  const items: CalItem[] = [
    ...site.dates.map((d): CalItem => ({ kind: 'key', date: d.date, title: d.title, streamId: d.streamId, id: d.id, done: !!d.doneAt, late: !d.doneAt && d.date < today })),
    ...site.acts.filter((a) => a.start).map((a): CalItem => ({ kind: 'start', date: a.start, title: a.title, streamId: a.streamId, id: a.id, done: progressOf(site, a) >= 100, late: false })),
    ...site.acts.filter((a) => a.end).map((a): CalItem => ({ kind: 'end', date: a.end, title: a.title, streamId: a.streamId, id: a.id, done: progressOf(site, a) >= 100, late: actState(site, a, today) === 'late' })),
    ...site.tasks.filter((t) => t.due).map((t): CalItem => ({ kind: 'task', date: t.due, title: t.title, streamId: t.streamId, id: t.id, done: t.status === 'closed', late: t.status === 'open' && t.due < today })),
  ].filter((x) => x.date.startsWith(month));
  const cells = Array.from({ length: Math.ceil((lead + count) / 7) * 7 }, (_, i) => {
    const n = i - lead + 1;
    const date = n >= 1 && n <= count ? `${month}-${String(n).padStart(2, '0')}` : '';
    return { date, n, items: date ? items.filter((x) => x.date === date) : [] };
  });
  return { cells, prev: addMonths(first, -1).slice(0, 7), next: addMonths(first, 1).slice(0, 7), label: new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${first}T00:00:00Z`)), count: items.length };
}

// ---- changes. Each one checks who is asking, checks what was typed, and writes one line in the project's log.
export const clean = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const lines = (v: unknown, max: number) => String(v ?? '').replace(/\r/g, '').trim().slice(0, max);
const dateOr = (v: unknown, what: string) => {
  const s = String(v ?? '').trim();
  if (s && !isDate(s)) throw new Refused(`${what} is not a date.`);
  return s;
};
function need(text: string, what: string, min = 3) {
  if (text.length < min) throw new Refused(`${what} needs at least ${min} letters.`);
  return text;
}
export const note = (site: Site, me: User, text: string) => {
  site.log.unshift({ id: newId(), at: Date.now(), byId: me.id, text });
  site.log.length = Math.min(site.log.length, 400);
};
// Open the project for a change: refuses anyone without a seat, then runs the change on a fresh copy and saves it.
export async function on<R>(siteId: string, me: User, state: State, change: (site: Site, seat: Seat) => R): Promise<{ out: R; site: Site }> {
  return edit((all) => {
    const site = all.sites.find((s) => s.id === siteId);
    const seat = site ? seatOf(site, me, state) : 'none';
    if (!site || seat === 'none') throw new Refused('That project is not open to you.');
    return { out: change(site, seat), site };
  });
}
const mustRun = (seat: Seat) => { if (!runs(seat)) throw new Refused('Only the project lead or an admin can change the plan.'); };
const mustWork = (seat: Seat) => { if (!works(seat)) throw new Refused('Only the project team can do that.'); };
const person = (site: Site, state: State, id: string, what: string) => {
  if (!id) return '';
  const u = crew(site, state).find((x) => x.id === id);
  if (!u || !u.active) throw new Refused(`${what} must be someone on this project. Add them under People first.`);
  return u.id;
};
const slugOf = (name: string) => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

export async function createSite(me: User, state: State, raw: Record<string, unknown>) {
  if (state.users.find((u) => u.id === me.id)?.role !== 'admin') throw new Refused('Only an admin can add a project.');
  const name = need(clean(raw.name, 60), 'The project name');
  const start = dateOr(raw.start, 'The start date'), end = dateOr(raw.end, 'The end date');
  if (!start) throw new Refused('Give the start date.');
  if (end && end < start) throw new Refused('The end date is before the start date.');
  const lead = clean(raw.leadId, 20);
  if (lead && !state.users.some((u) => u.id === lead && u.active)) throw new Refused('Choose the project lead from the team.');
  const slug = slugOf(name);
  if (!slug) throw new Refused('Use letters or numbers in the project name.');
  return edit((all) => {
    if (all.sites.some((s) => s.slug === slug || s.name.toLowerCase() === name.toLowerCase())) throw new Refused('There is already a project with that name.');
    const site: Site = { id: newId(), slug, name, client: name, place: clean(raw.place, 80), about: lines(raw.about, 600), leadId: lead, memberIds: [], start, end, streams: [], acts: [], dates: [], tasks: [], log: [], createdAt: Date.now() };
    note(site, me, 'Opened the project.');
    all.sites.push(site);
    return site;
  });
}
export const saveSite = (id: string, me: User, state: State, raw: Record<string, unknown>) => on(id, me, state, (site, seat) => {
  mustRun(seat);
  const start = dateOr(raw.start, 'The start date'), end = dateOr(raw.end, 'The end date');
  if (!start) throw new Refused('Give the start date.');
  if (end && end < start) throw new Refused('The end date is before the start date.');
  Object.assign(site, { place: clean(raw.place, 80), about: lines(raw.about, 600), start, end });
  note(site, me, 'Changed the project details.');
});
// People: an admin or the lead adds and removes members; only an admin names the lead.
export const setLead = (id: string, me: User, state: State, userId: string) => on(id, me, state, (site, seat) => {
  if (seat !== 'admin') throw new Refused('Only an admin can name the project lead.');
  const u = state.users.find((x) => x.id === userId && x.active);
  if (!u) throw new Refused('Choose the project lead from the team.');
  if (site.leadId && site.leadId !== u.id && !site.memberIds.includes(site.leadId)) site.memberIds.push(site.leadId); // the earlier lead stays on as a member
  site.leadId = u.id;
  site.memberIds = site.memberIds.filter((x) => x !== u.id);
  note(site, me, `Made ${u.name} the project lead.`);
  return u;
});
export const addMember = (id: string, me: User, state: State, userId: string) => on(id, me, state, (site, seat) => {
  mustRun(seat);
  const u = state.users.find((x) => x.id === userId && x.active);
  if (!u) throw new Refused('Choose someone from the team.');
  if (site.leadId === u.id || site.memberIds.includes(u.id)) throw new Refused(`${u.name} is already on this project.`);
  site.memberIds.push(u.id);
  note(site, me, `Added ${u.name} to the project.`);
  return u;
});
export const removeMember = (id: string, me: User, state: State, userId: string) => on(id, me, state, (site, seat) => {
  mustRun(seat);
  if (!site.memberIds.includes(userId)) throw new Refused('That person is not a member of this project.');
  const held = site.tasks.filter((t) => t.status === 'open' && t.assigneeId === userId).length + site.acts.filter((a) => a.ownerId === userId && progressOf(site, a) < 100).length;
  if (held) throw new Refused(`They still hold ${held} open ${held === 1 ? 'item' : 'items'} here. Give those to someone else first.`);
  site.memberIds = site.memberIds.filter((x) => x !== userId);
  note(site, me, `Removed ${state.users.find((u) => u.id === userId)?.name ?? 'someone'} from the project.`);
});
// Work streams
export const saveStream = (id: string, me: User, state: State, raw: Record<string, unknown>) => on(id, me, state, (site, seat) => {
  mustRun(seat);
  const title = need(clean(raw.title, 80), 'The work stream name');
  const part = clean(raw.part, 2).toUpperCase();
  const have = site.streams.find((s) => s.id === raw.id);
  if (site.streams.some((s) => s !== have && s.title.toLowerCase() === title.toLowerCase())) throw new Refused('There is already a work stream with that name.');
  if (have) {
    Object.assign(have, { title, part, note: lines(raw.note, 4000) });
    note(site, me, `Changed work stream ${have.no}, ${title}.`);
    return have;
  }
  if (site.streams.length >= 20) throw new Refused('A project can have up to 20 work streams.');
  const made: Stream = { id: newId(), no: site.streams.length + 1, part, title, note: lines(raw.note, 4000) };
  site.streams.push(made);
  note(site, me, `Added work stream ${made.no}, ${title}.`);
  return made;
});
export const removeStream = (id: string, me: User, state: State, streamId: string) => on(id, me, state, (site, seat) => {
  mustRun(seat);
  const s = site.streams.find((x) => x.id === streamId);
  if (!s) throw new Refused('That work stream no longer exists.');
  if (site.acts.some((a) => a.streamId === s.id) || site.tasks.some((t) => t.streamId === s.id)) throw new Refused('Remove or move its activities and tasks first.');
  if ((site.files ?? []).some((f) => f.streamId === s.id) || (site.tables ?? []).some((t) => t.streamId === s.id)) throw new Refused('Remove its files and tables first.');
  site.streams = site.streams.filter((x) => x !== s);
  site.streams.forEach((x, i) => (x.no = i + 1));
  site.dates.forEach((d) => { if (d.streamId === s.id) d.streamId = ''; });
  note(site, me, `Removed the work stream ${s.title}.`);
});
// Activities: the bars of the Gantt chart
export const saveAct = (id: string, me: User, state: State, raw: Record<string, unknown>) => on(id, me, state, (site, seat) => {
  const have = site.acts.find((a) => a.id === raw.id);
  // The owner of an activity may report its progress and notes; everything else is the lead's.
  const ownOnly = !runs(seat) && !!have && have.ownerId === me.id;
  if (!ownOnly) mustRun(seat);
  const auto = raw.auto === 'on' || raw.auto === true;
  const progress = Math.round(Number(raw.progress ?? 0));
  if (!auto && !(progress >= 0 && progress <= 100)) throw new Refused('Progress is a number from 0 to 100.');
  if (ownOnly) {
    Object.assign(have!, { auto, progress: auto ? have!.progress : progress, note: lines(raw.note, 2000) });
    note(site, me, `Reported ${auto ? 'progress from its tasks' : `${progress}%`} on ${have!.title}.`);
    return have!;
  }
  const title = need(clean(raw.title, 200), 'The activity');
  const stream = site.streams.find((s) => s.id === raw.streamId);
  if (!stream) throw new Refused('Choose the work stream.');
  const start = dateOr(raw.start, 'The start date'), end = dateOr(raw.end, 'The end date');
  if (!!start !== !!end) throw new Refused('Give both a start and an end date, or leave both empty.');
  if (end && end < start) throw new Refused('The end date is before the start date.');
  const afterId = clean(raw.afterId, 20);
  if (afterId) {
    if (!site.acts.some((a) => a.id === afterId) || afterId === have?.id) throw new Refused('Choose another activity for this one to start after.');
    // following the chain of "starts after" from the chosen activity must never come back to this one
    for (let at = site.acts.find((a) => a.id === afterId), hops = 0; at && have; at = site.acts.find((a) => a.id === at!.afterId), hops++) {
      if (at.afterId === have.id || hops > site.acts.length) throw new Refused('Those activities would be waiting for each other in a circle.');
    }
  }
  const fields = { streamId: stream.id, title, start, end, ownerId: person(site, state, clean(raw.ownerId, 20), 'The owner'), auto, note: lines(raw.note, 2000), afterId };
  if (have) {
    const moved = have.streamId !== stream.id;
    Object.assign(have, fields, auto ? {} : { progress });
    if (moved) site.tasks.forEach((t) => { if (t.actId === have.id) t.streamId = stream.id; });
    note(site, me, `Changed the activity ${title}${start ? `: ${longDate(start)} to ${longDate(end)}` : ''}.`);
    return have;
  }
  if (site.acts.length >= 300) throw new Refused('A project can have up to 300 activities.');
  const made: Activity = { id: newId(), ...fields, progress: auto ? 0 : progress };
  site.acts.push(made);
  note(site, me, `Added the activity ${title}.`);
  return made;
});
export const removeAct = (id: string, me: User, state: State, actId: string) => on(id, me, state, (site, seat) => {
  mustRun(seat);
  const a = site.acts.find((x) => x.id === actId);
  if (!a) throw new Refused('That activity no longer exists.');
  site.acts = site.acts.filter((x) => x !== a);
  site.acts.forEach((x) => { if (x.afterId === a.id) x.afterId = ''; });
  site.tasks.forEach((t) => { if (t.actId === a.id) t.actId = ''; }); // its tasks stay, under the work stream
  (site.files ?? []).forEach((f) => { if (f.actId === a.id) f.actId = ''; });
  note(site, me, `Removed the activity ${a.title}.`);
});
// The baseline: today's planned dates, frozen. Later changes to an activity's dates show as slippage against it.
export const setBaseline = (id: string, me: User, state: State) => on(id, me, state, (site, seat) => {
  mustRun(seat);
  const dated = site.acts.filter((a) => a.start && a.end);
  if (!dated.length) throw new Refused('Give the activities their dates first; there is nothing to freeze yet.');
  site.acts.forEach((a) => { if (a.start && a.end) a.base = { start: a.start, end: a.end }; else delete a.base; });
  Object.assign(site, { baseAt: Date.now(), baseById: me.id });
  note(site, me, `Set the baseline from today's dates of ${dated.length} ${dated.length === 1 ? 'activity' : 'activities'}.`);
  return dated.length;
});
// Key dates
export const saveDate = (id: string, me: User, state: State, raw: Record<string, unknown>) => on(id, me, state, (site, seat) => {
  mustRun(seat);
  const title = need(clean(raw.title, 120), 'The key date');
  const date = dateOr(raw.date, 'The date');
  if (!date) throw new Refused('Give the date.');
  const streamId = site.streams.find((s) => s.id === raw.streamId)?.id ?? '';
  const have = site.dates.find((d) => d.id === raw.id);
  if (have) Object.assign(have, { title, date, streamId });
  else {
    if (site.dates.length >= 100) throw new Refused('A project can have up to 100 key dates.');
    site.dates.push({ id: newId(), title, date, streamId, doneAt: 0 });
  }
  note(site, me, `${have ? 'Changed' : 'Added'} the key date ${title}, ${longDate(date)}.`);
});
export const markDate = (id: string, me: User, state: State, dateId: string, done: boolean) => on(id, me, state, (site, seat) => {
  mustRun(seat);
  const d = site.dates.find((x) => x.id === dateId);
  if (!d) throw new Refused('That key date no longer exists.');
  d.doneAt = done ? Date.now() : 0;
  note(site, me, `${done ? 'Marked' : 'Reopened'} the key date ${d.title}${done ? ' as met' : ''}.`);
});
export const removeDate = (id: string, me: User, state: State, dateId: string) => on(id, me, state, (site, seat) => {
  mustRun(seat);
  const d = site.dates.find((x) => x.id === dateId);
  if (!d) throw new Refused('That key date no longer exists.');
  site.dates = site.dates.filter((x) => x !== d);
  note(site, me, `Removed the key date ${d.title}.`);
});
// Tasks
const PRIORITY = ['high', 'normal', 'low'] as const;
function taskFields(site: Site, state: State, raw: Record<string, unknown>) {
  const title = need(clean(raw.title, 200), 'The task');
  const act = site.acts.find((a) => a.id === raw.actId);
  const stream = site.streams.find((s) => s.id === (act?.streamId ?? raw.streamId));
  if (!stream) throw new Refused('Choose the work stream or activity this task belongs to.');
  const assigneeId = person(site, state, clean(raw.assigneeId, 20), 'The person');
  if (!assigneeId) throw new Refused('Choose who the task is for.');
  const priority = PRIORITY.find((p) => p === raw.priority) ?? 'normal';
  return { title, details: lines(raw.details, 4000), streamId: stream.id, actId: act?.id ?? '', assigneeId, priority, due: dateOr(raw.due, 'The due date') };
}
export const addTask = (id: string, me: User, state: State, raw: Record<string, unknown>) => on(id, me, state, (site, seat) => {
  mustWork(seat);
  if (site.tasks.length >= 3000) throw new Refused('This project has reached 3,000 tasks.');
  const task: STask = { id: newId(), ...taskFields(site, state, raw), createdById: me.id, status: 'open', createdAt: Date.now(), closedAt: 0, closedById: '', update: '', comments: [] };
  site.tasks.push(task);
  note(site, me, `Gave ${state.users.find((u) => u.id === task.assigneeId)?.name ?? 'someone'} the task ${task.title}.`);
  return task;
});
const holds = (t: STask, me: User, seat: Seat) => runs(seat) || (works(seat) && (t.assigneeId === me.id || t.createdById === me.id));
export const taskOf = (site: Site, taskId: string) => {
  const t = site.tasks.find((x) => x.id === taskId);
  if (!t) throw new Refused('That task no longer exists.');
  return t;
};
export const saveTask = (id: string, me: User, state: State, raw: Record<string, unknown>) => on(id, me, state, (site, seat) => {
  const t = taskOf(site, String(raw.id));
  if (!holds(t, me, seat)) throw new Refused('Only the person doing the task, the person who gave it, or the project lead can change it.');
  if (t.status !== 'open') throw new Refused('Reopen the task before changing it.');
  const before = t.assigneeId;
  Object.assign(t, taskFields(site, state, raw));
  note(site, me, `Changed the task ${t.title}.`);
  return { task: t, moved: before !== t.assigneeId };
});
export const closeTask = (id: string, me: User, state: State, taskId: string, update: string) => on(id, me, state, (site, seat) => {
  const t = taskOf(site, taskId);
  if (!holds(t, me, seat)) throw new Refused('Only the person doing the task, the person who gave it, or the project lead can close it.');
  if (t.status !== 'open') throw new Refused('That task is already closed.');
  if (isOpen(site) && !t.parentId && subsOf(site, t.id).some((x) => x.status === 'open')) throw new Refused('Close its open sub-tasks first.');
  Object.assign(t, { status: 'closed', closedAt: Date.now(), closedById: me.id, update: need(lines(update, 4000), 'The update') });
  note(site, me, `Closed the task ${t.title}.`);
  return t;
});
export const reopenTask = (id: string, me: User, state: State, taskId: string) => on(id, me, state, (site, seat) => {
  const t = taskOf(site, taskId);
  if (!holds(t, me, seat)) throw new Refused('Only the person doing the task, the person who gave it, or the project lead can reopen it.');
  if (t.status === 'open') throw new Refused('That task is already open.');
  if (t.parentId && site.tasks.find((x) => x.id === t.parentId)?.status === 'closed') throw new Refused('Reopen its master task first.');
  Object.assign(t, { status: 'open', closedAt: 0, closedById: '' });
  note(site, me, `Reopened the task ${t.title}.`);
  return t;
});
export const commentTask = (id: string, me: User, state: State, taskId: string, text: string) => on(id, me, state, (site) => {
  const t = taskOf(site, taskId);
  if (t.comments.length >= 500) throw new Refused('This task has reached 500 comments.');
  const c: Note = { id: newId(), byId: me.id, text: need(lines(text, 2000), 'The comment', 1), at: Date.now() };
  t.comments.push(c);
  return { task: t, comment: c };
});
// ---- Team boards (site.kind === 'open'). There is no plan and no work streams. Anyone on the project starts a master
// task, breaks it into sub-tasks for other people on the project, and the talk about it runs underneath the master task.
export const isOpen = (site: Site) => site.kind === 'open';
export const mastersOf = (site: Site) => site.tasks.filter((t) => !t.parentId);
export const subsOf = (site: Site, masterId: string) => site.tasks.filter((t) => t.parentId === masterId);
const mustBeBoard = (site: Site) => { if (!isOpen(site)) throw new Refused('This project keeps a plan. Add its tasks under a work stream.'); };
const blank = { streamId: '', actId: '', status: 'open' as const, closedAt: 0, closedById: '', update: '', comments: [] as Note[] };
export const addMaster = (id: string, me: User, state: State, raw: Record<string, unknown>) => on(id, me, state, (site, seat) => {
  mustBeBoard(site); mustWork(seat);
  if (site.tasks.length >= 3000) throw new Refused('This project has reached 3,000 tasks.');
  const task: STask = { ...blank, comments: [], id: newId(), title: need(clean(raw.title, 200), 'The master task'), details: lines(raw.details, 4000), assigneeId: me.id, createdById: me.id, priority: PRIORITY.find((p) => p === raw.priority) ?? 'normal', due: dateOr(raw.due, 'The due date'), createdAt: Date.now() };
  site.tasks.push(task);
  note(site, me, `Started the master task ${task.title}.`);
  return task;
});
export const addSub = (id: string, me: User, state: State, raw: Record<string, unknown>) => on(id, me, state, (site, seat) => {
  mustBeBoard(site); mustWork(seat);
  const master = taskOf(site, String(raw.masterId));
  if (master.parentId) throw new Refused('A sub-task cannot have sub-tasks of its own.');
  if (master.status !== 'open') throw new Refused('Reopen the master task before adding to it.');
  if (subsOf(site, master.id).length >= 100) throw new Refused('A master task can have up to 100 sub-tasks.');
  if (site.tasks.length >= 3000) throw new Refused('This project has reached 3,000 tasks.');
  const assigneeId = person(site, state, clean(raw.assigneeId, 20), 'The person');
  if (!assigneeId) throw new Refused('Choose who the sub-task is for.');
  const task: STask = { ...blank, comments: [], id: newId(), parentId: master.id, title: need(clean(raw.title, 300), 'The sub-task'), details: lines(raw.details, 4000), assigneeId, createdById: me.id, priority: PRIORITY.find((p) => p === raw.priority) ?? 'normal', due: dateOr(raw.due, 'The due date'), createdAt: Date.now() };
  // Taking up one of Claude's ideas marks it as taken, so two people do not add the same thing.
  const idea = raw.ideaId ? master.comments.find((n) => n.id === raw.noteId)?.ideas?.find((i) => i.id === raw.ideaId) : undefined;
  if (raw.ideaId && !idea) throw new Refused('That suggestion is no longer there.');
  if (idea?.takenAs && site.tasks.some((x) => x.id === idea.takenAs)) throw new Refused('That suggestion has already been added as a sub-task.');
  if (idea) idea.takenAs = task.id;
  site.tasks.push(task);
  note(site, me, `Gave ${state.users.find((u) => u.id === assigneeId)?.name ?? 'someone'} the sub-task ${task.title}.`);
  return { task, master };
});
export const saveBoardTask = (id: string, me: User, state: State, raw: Record<string, unknown>) => on(id, me, state, (site, seat) => {
  mustBeBoard(site);
  const t = taskOf(site, String(raw.id));
  if (!holds(t, me, seat)) throw new Refused('Only the person doing it, the person who added it, or the project lead can change it.');
  if (t.status !== 'open') throw new Refused('Reopen it before changing it.');
  const before = t.assigneeId;
  const assigneeId = t.parentId ? person(site, state, clean(raw.assigneeId, 20), 'The person') : t.assigneeId;
  if (!assigneeId) throw new Refused('Choose who the sub-task is for.');
  Object.assign(t, { title: need(clean(raw.title, t.parentId ? 300 : 200), t.parentId ? 'The sub-task' : 'The master task'), details: lines(raw.details, 4000), due: dateOr(raw.due, 'The due date'), priority: PRIORITY.find((p) => p === raw.priority) ?? t.priority, assigneeId });
  note(site, me, `Changed ${t.parentId ? 'the sub-task' : 'the master task'} ${t.title}.`);
  return { task: t, moved: before !== t.assigneeId };
});
export const removeBoardTask = (id: string, me: User, state: State, taskId: string) => on(id, me, state, (site, seat) => {
  mustBeBoard(site);
  const t = taskOf(site, taskId);
  if (!(runs(seat) || (works(seat) && t.createdById === me.id))) throw new Refused('Only the person who added it, the project lead or an admin can delete it.');
  if (!t.parentId && subsOf(site, t.id).length) throw new Refused('Delete its sub-tasks first.');
  site.tasks = site.tasks.filter((x) => x !== t);
  (site.files ?? []).forEach((f) => { if (f.taskId === t.id) f.taskId = ''; });
  note(site, me, `Deleted ${t.parentId ? 'the sub-task' : 'the master task'} ${t.title}.`);
  return t;
});
// Claude's answer, written into the master task's thread for everyone on it to see.
export const addAiNote = (id: string, me: User, state: State, masterId: string, text: string, ideas: { title: string; why: string }[]) => on(id, me, state, (site, seat) => {
  mustBeBoard(site); mustWork(seat);
  const t = taskOf(site, masterId);
  if (t.comments.length >= 500) throw new Refused('This thread has reached 500 messages.');
  const n: Note = { id: newId(), byId: 'claude', askedById: me.id, ai: true, at: Date.now(), text: lines(text, 3000), ideas: ideas.slice(0, 8).map((i) => ({ id: newId(), title: clean(i.title, 200), why: clean(i.why, 300) })).filter((i) => i.title.length >= 3) };
  t.comments.push(n);
  return { task: t, note: n };
});
export const AI_PER_THREAD = 20;

export const removeTask = (id: string, me: User, state: State, taskId: string) => on(id, me, state, (site, seat) => {
  mustRun(seat);
  const t = taskOf(site, taskId);
  site.tasks = site.tasks.filter((x) => x !== t);
  (site.files ?? []).forEach((f) => { if (f.taskId === t.id) f.taskId = ''; }); // its files stay, under the work stream
  note(site, me, `Deleted the task ${t.title}.`);
});
