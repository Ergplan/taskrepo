import { randomBytes } from 'node:crypto';
import { redirect } from 'next/navigation';
import { canOpen } from './access';
import { anyUser } from './auth';
import { sql } from './chat';
import { getState, type State, type User } from './data';
import type { Mail } from './mail';
import seed from './hx-seed.json';

// The Haldiram page: tasks jouleWise and Haldiram track together, by plant, by category and by date.
// Everything lives in Postgres next to the chat. Tables are made, and the agenda sheet imported, on first use.

export type Side = 'jouleWise' | 'Haldiram';
export type Status = 'open' | 'doing' | 'hold' | 'done';
export const STATUS: Record<Status, string> = { open: 'Not started', doing: 'In progress', hold: 'On hold', done: 'Done' };
export const WITH = ['jouleWise', 'Haldiram', 'Both'] as const;
export type Plant = { id: string; name: string; location: string; sort: number };
export type Cat = { id: string; name: string; sort: number };
export type Milestone = { id: string; taskId: string; title: string; due: string; doneAt: number; doneBy: string; sort: number };
export type HxTask = {
  id: string; plantId: string; catId: string; title: string; note: string; next: string; remarks: string; status: Status;
  with: (typeof WITH)[number]; ownerId: string; due: string; watchers: string[]; byId: string; at: number; updated: number; doneAt: number;
  ms: Milestone[]; comments: number; files: number;
};
export type HxComment = { id: string; taskId: string; byId: string; body: string; at: number };
export type HxFile = { id: string; taskId: string; name: string; type: string; size: number; byId: string; at: number };
export type LogRow = { taskId: string; byId: string; what: string; at: number };
export type Me = { user: User; side: Side; admin: boolean; superAdmin: boolean; allowed: boolean };
export type Person = { id: string; name: string; email: string; side: Side; admin: boolean; active: boolean; user: User };

export const newId = () => randomBytes(8).toString('hex');
export const today = () => new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const site = (process.env.APP_URL ?? 'https://tasks.joulewise.tech').replace(/\/$/, '');

// Who is here, and what they may do. Super admin: an admin of the whole app. Admins of this page: super admins,
// team members made Haldiram-page admins, and Haldiram's own admins. Everyone on the page can work on tasks.
// `allowed`: whether they may open the page at all. Team members need an admin to let them in (lib/access.ts).
export function meOf(user: User, state: State): Me {
  const guest = state.guests.some((g) => g.id === user.id);
  const superAdmin = !guest && user.role === 'admin';
  return { user, side: guest ? 'Haldiram' : 'jouleWise', superAdmin, admin: superAdmin || user.hx === 'admin', allowed: canOpen(user, state) };
}
// For the page's actions: someone signed in who may not open the page is sent to it, where they are told why.
export async function hxMe(): Promise<Me> {
  const user = await anyUser();
  if (!user) redirect('/haldiram/login');
  const me = meOf(user, await getState());
  if (!me.allowed) redirect('/haldiram');
  return me;
}
// For the page itself and its data routes: null for anyone signed out or not let in.
export async function hxMeOrNull(): Promise<Me | null> {
  const user = await anyUser();
  if (!user) return null;
  const me = meOf(user, await getState());
  return me.allowed ? me : null;
}
// The people of the page: Haldiram's people and the team members who may open it. Only they can own tasks, are
// listed, and get its emails and morning summary.
export function peopleOf(state: State): Person[] {
  const team = state.users.filter((u) => canOpen(u, state)).map((u) => ({ id: u.id, name: u.name, email: u.email, side: 'jouleWise' as Side, admin: u.role === 'admin' || u.hx === 'admin', active: u.active, user: u }));
  const guests = state.guests.map((u) => ({ id: u.id, name: u.name, email: u.email, side: 'Haldiram' as Side, admin: u.hx === 'admin', active: u.active, user: u }));
  return [...team, ...guests];
}

const g = globalThis as unknown as { __hxReady?: Promise<void> };
export function ready() {
  return (g.__hxReady ??= setUp().catch((e) => {
    g.__hxReady = undefined;
    throw e;
  }));
}

async function setUp() {
  const db = sql();
  // The database is far from the app's servers (each trip is about 0.2 s), so a server that starts up checks with
  // one query that the tables are there, instead of sending a dozen "create if missing" statements one by one.
  if (await made(db`select 1 from hx_meta where k = 'seeded'`)) return;
  await db`create table if not exists hx_plants (id text primary key, name text not null, location text not null default '', sort int not null default 0, at bigint not null)`;
  await db`create table if not exists hx_cats (id text primary key, name text not null, sort int not null default 0, at bigint not null)`;
  await db`create table if not exists hx_tasks (id text primary key, plant_id text not null, cat_id text not null, title text not null,
    note text not null default '', next text not null default '', remarks text not null default '', status text not null default 'open',
    with_side text not null default 'Both', owner_id text not null default '', due text not null default '', watchers jsonb not null default '[]',
    by_id text not null default '', at bigint not null, updated bigint not null, done_at bigint not null default 0)`;
  await db`create table if not exists hx_ms (id text primary key, task_id text not null, title text not null, due text not null default '',
    done_at bigint not null default 0, done_by text not null default '', sort int not null default 0)`;
  await db`create index if not exists hx_ms_task on hx_ms (task_id)`;
  await db`create table if not exists hx_comments (id text primary key, task_id text not null, by_id text not null, body text not null, at bigint not null)`;
  await db`create index if not exists hx_comments_task on hx_comments (task_id, at)`;
  await db`create table if not exists hx_files (id text primary key, task_id text not null, name text not null, type text not null, size int not null, by_id text not null, at bigint not null)`;
  await db`create table if not exists hx_log (id text primary key, task_id text not null, by_id text not null, what text not null, at bigint not null)`;
  await db`create index if not exists hx_log_at on hx_log (at)`;
  await db`create table if not exists hx_mail (user_id text not null, kind text not null, day text not null, primary key (user_id, kind, day))`;
  await db`create table if not exists hx_meta (k text primary key, v text not null)`;
  await db.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(4208)`;
    if ((await tx`select 1 from hx_meta where k = 'seeded'`).length) return;
    const now = Date.now();
    const pid = new Map<string, string>(), cid = new Map<string, string>();
    for (const [i, p] of seed.plants.entries()) {
      pid.set(p.name, newId());
      await tx`insert into hx_plants ${tx({ id: pid.get(p.name)!, name: p.name, location: p.location, sort: i, at: now })}`;
    }
    for (const [i, c] of seed.categories.entries()) {
      cid.set(c, newId());
      await tx`insert into hx_cats ${tx({ id: cid.get(c)!, name: c, sort: i, at: now })}`;
    }
    for (const [i, t] of seed.tasks.entries()) {
      const id = newId();
      const at = now + i; // keeps the sheet's order
      await tx`insert into hx_tasks ${tx({ id, plant_id: pid.get(t.plant)!, cat_id: cid.get(t.category)!, title: t.title, note: t.note, next: t.next, remarks: t.remarks, status: t.status, with_side: t.with, due: t.due, by_id: '', at, updated: at, done_at: t.status === 'done' ? at : 0 })}`;
      for (const [j, m] of t.milestones.entries()) await tx`insert into hx_ms ${tx({ id: newId(), task_id: id, title: m.title, due: m.due, sort: j })}`;
      await tx`insert into hx_log ${tx({ id: newId(), task_id: id, by_id: '', what: 'imported from the agenda sheet of 30 Nov 2026', at })}`;
    }
    await tx`insert into hx_meta ${tx({ k: 'seeded', v: String(now) })}`;
  });
}

// True when the query finds a row; false when it finds none or its table does not exist yet.
async function made(query: PromiseLike<readonly unknown[]>) {
  try {
    return (await query).length > 0;
  } catch {
    return false;
  }
}

const num = (v: unknown) => Number(v) || 0;
const list = (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : v) as string[];

// Everything the page shows. The tracker is small (hundreds of tasks), so it is read whole and cut in memory.
export async function snapshot() {
  await ready();
  const db = sql();
  const [plants, cats, tasks, ms, counts] = await Promise.all([
    db`select * from hx_plants order by sort, name`,
    db`select * from hx_cats order by sort, name`,
    db`select * from hx_tasks order by at`,
    db`select * from hx_ms order by sort, due`,
    db`select task_id, (select count(*) from hx_comments c where c.task_id = t.id)::int as comments, (select count(*) from hx_files f where f.task_id = t.id)::int as files
       from (select id, id as task_id from hx_tasks) t`,
  ]);
  const byTask = new Map<string, Milestone[]>();
  for (const m of ms) {
    const row: Milestone = { id: m.id, taskId: m.task_id, title: m.title, due: m.due, doneAt: num(m.done_at), doneBy: m.done_by, sort: m.sort };
    byTask.set(row.taskId, [...(byTask.get(row.taskId) ?? []), row]);
  }
  const n = new Map(counts.map((c) => [String(c.task_id), { comments: num(c.comments), files: num(c.files) }]));
  return {
    plants: plants.map((p) => ({ id: p.id, name: p.name, location: p.location, sort: p.sort }) as Plant),
    cats: cats.map((c) => ({ id: c.id, name: c.name, sort: c.sort }) as Cat),
    tasks: tasks.map((t): HxTask => ({
      id: t.id, plantId: t.plant_id, catId: t.cat_id, title: t.title, note: t.note, next: t.next, remarks: t.remarks, status: t.status as Status,
      with: t.with_side, ownerId: t.owner_id, due: t.due, watchers: list(t.watchers), byId: t.by_id, at: num(t.at), updated: num(t.updated), doneAt: num(t.done_at),
      ms: (byTask.get(t.id) ?? []).sort((a, b) => a.sort - b.sort || (a.due || '9').localeCompare(b.due || '9')),
      comments: n.get(t.id)?.comments ?? 0, files: n.get(t.id)?.files ?? 0,
    })),
  };
}
export type Snap = Awaited<ReturnType<typeof snapshot>>;

export async function detail(taskId: string) {
  await ready();
  const db = sql();
  // Speed: these run on every task click. A query with a parameter costs the database client an extra trip to the
  // database (it asks for the parameter's type first), so the id goes into the text. It is checked to be letters and
  // digits only, which is all a task id ever is, so nothing else can get into the query.
  const id = /^[a-z0-9]{1,40}$/i.test(taskId) ? taskId : '-';
  const [comments, files, log] = await Promise.all([
    db.unsafe(`select * from hx_comments where task_id = '${id}' order by at`),
    db.unsafe(`select * from hx_files where task_id = '${id}' order by at desc`),
    db.unsafe(`select * from hx_log where task_id = '${id}' order by at desc limit 30`),
  ]);
  return {
    comments: comments.map((c): HxComment => ({ id: c.id, taskId: c.task_id, byId: c.by_id, body: c.body, at: num(c.at) })),
    files: files.map((f): HxFile => ({ id: f.id, taskId: f.task_id, name: f.name, type: f.type, size: num(f.size), byId: f.by_id, at: num(f.at) })),
    log: log.map((l): LogRow => ({ taskId: l.task_id, byId: l.by_id, what: l.what, at: num(l.at) })),
  };
}

export async function allFiles() {
  await ready();
  const rows = await sql()`select * from hx_files order by at desc limit 500`;
  return rows.map((f): HxFile => ({ id: f.id, taskId: f.task_id, name: f.name, type: f.type, size: num(f.size), byId: f.by_id, at: num(f.at) }));
}

export async function log(taskId: string, byId: string, what: string) {
  await sql()`insert into hx_log ${sql()({ id: newId(), task_id: taskId, by_id: byId, what, at: Date.now() })}`;
}
export async function logSince(at: number) {
  await ready();
  const rows = await sql()`select * from hx_log where at > ${at} order by at`;
  return rows.map((l): LogRow => ({ taskId: l.task_id, byId: l.by_id, what: l.what, at: num(l.at) }));
}

// The next milestone not yet done, and how far along the task is (done milestones of all, or all the way when done).
export function progress(t: HxTask) {
  const total = t.ms.length;
  const done = t.ms.filter((m) => m.doneAt).length;
  const next = t.ms.find((m) => !m.doneAt) ?? null;
  const share = t.status === 'done' ? 1 : total ? done / total : t.status === 'doing' ? 0.15 : 0;
  return { total, done, next, share };
}
// The date that matters now: the next open milestone's date, else the task's own due date.
export const keyDate = (t: HxTask) => (t.status === 'done' ? '' : progress(t).next?.due || t.due);
export function dueLabel(day: string) {
  if (!day) return { text: 'No date', tone: '' };
  const now = today();
  const diff = Math.round((Date.parse(day) - Date.parse(now)) / 864e5);
  const pretty = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
  if (diff < 0) return { text: `${pretty}, ${-diff} ${diff === -1 ? 'day' : 'days'} late`, tone: 'late' };
  if (diff === 0) return { text: `${pretty}, today`, tone: 'soon' };
  if (diff <= 7) return { text: `${pretty}, in ${diff} ${diff === 1 ? 'day' : 'days'}`, tone: 'soon' };
  return { text: pretty, tone: '' };
}
export const pretty = (day: string) => (day ? new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`)) : '');
export const when = (at: number) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(at));

// The one way tasks are cut: by the page's filters, by an export, by the agent's questions.
export type Cut = { plant?: string; category?: string; status?: string; with?: string; owner?: string; overdue?: boolean; dueFrom?: string; dueTo?: string; text?: string; ids?: string[]; includeDone?: boolean };
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
export function cut(snap: Snap, c: Cut, people: Person[] = []) {
  const plant = c.plant ? snap.plants.filter((p) => norm(p.name).includes(norm(c.plant!)) || p.id === c.plant) : null;
  const cat = c.category ? snap.cats.filter((x) => norm(x.name).includes(norm(c.category!)) || x.id === c.category) : null;
  const words = (c.text ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const now = today();
  return snap.tasks.filter((t) => {
    if (c.ids?.length && !c.ids.includes(t.id)) return false;
    if (plant && !plant.some((p) => p.id === t.plantId)) return false;
    if (cat && !cat.some((x) => x.id === t.catId)) return false;
    if (c.status) {
      const s = c.status.toLowerCase();
      const wanted = s === 'open' || s === 'pending' || s === 'active' ? t.status !== 'done' : (Object.keys(STATUS) as Status[]).find((k) => k === s || STATUS[k].toLowerCase() === s);
      if (wanted === undefined ? true : typeof wanted === 'boolean' ? !wanted : t.status !== wanted) return false;
    } else if (!c.includeDone && (c.overdue || c.dueFrom || c.dueTo) && t.status === 'done') return false;
    if (c.with && t.with.toLowerCase() !== c.with.toLowerCase()) return false;
    if (c.owner) {
      const who = people.find((p) => p.id === c.owner || norm(p.name).includes(norm(c.owner!)));
      if (!who || t.ownerId !== who.id) return false;
    }
    const day = keyDate(t);
    if (c.overdue && !(day && day < now)) return false;
    if (c.dueFrom && !(day && day >= c.dueFrom)) return false;
    if (c.dueTo && !(day && day <= c.dueTo)) return false;
    if (words.length) {
      const hay = [t.title, t.note, t.next, t.remarks, ...t.ms.map((m) => m.title), snap.plants.find((p) => p.id === t.plantId)?.name, snap.cats.find((x) => x.id === t.catId)?.name].join(' ').toLowerCase();
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  });
}

// A flat row per task, for tables, exports and the agent.
export function rowsOf(snap: Snap, tasks: HxTask[], people: Person[]) {
  const name = (id: string) => people.find((p) => p.id === id)?.name ?? '';
  return tasks.map((t) => {
    const p = progress(t);
    return {
      id: t.id,
      plant: snap.plants.find((x) => x.id === t.plantId)?.name ?? '',
      category: snap.cats.find((x) => x.id === t.catId)?.name ?? '',
      task: t.title,
      status: STATUS[t.status],
      with: t.with,
      owner: name(t.ownerId),
      due: t.due,
      nextMilestone: p.next?.title ?? '',
      nextMilestoneDue: p.next?.due ?? '',
      milestonesDone: `${p.done}/${p.total}`,
      currentStatus: t.note,
      nextStep: t.next,
      remarks: t.remarks,
      updated: new Date(t.updated).toISOString().slice(0, 10),
    };
  });
}
export type Row = ReturnType<typeof rowsOf>[number];
export const COLUMNS: [keyof Row, string][] = [
  ['plant', 'Plant'], ['category', 'Category'], ['task', 'Task'], ['status', 'Status'], ['with', 'With'], ['owner', 'Owner'], ['due', 'Due'],
  ['nextMilestone', 'Next milestone'], ['nextMilestoneDue', 'Milestone due'], ['milestonesDone', 'Milestones done'], ['currentStatus', 'Current status'],
  ['nextStep', 'Next step'], ['remarks', 'Remarks'], ['updated', 'Last updated'],
];

// Emails about the page. Nobody is mailed about their own change (lib/mail's notify skips that and people who turned emails off).
export const SYSTEM: User = { id: 'hx-system', name: 'jouleWise × Haldiram', email: 'tasks@joulewise.tech', role: 'member', active: true, pass: null, sv: 0, invite: null, inviteExp: 0, fails: 0, lockUntil: 0, createdAt: 0 };
const FOOTER = 'You get these emails because you are on the jouleWise × Haldiram task page. To stop them, open Your account on that page.';
export function hxMail(to: User, from: User, subject: string, lead: string, title: string, facts: string, note: Mail['note'] | undefined, taskId?: string): Mail {
  return { to, from, subject, lead, title, facts, note, link: `${site}/haldiram${taskId ? `?task=${taskId}` : ''}`, button: taskId ? 'Open the task' : 'Open the Haldiram page', footer: FOOTER };
}
// Who hears about a change to a task: its owner, whoever created it, everyone who commented, and its followers.
export async function audience(t: HxTask) {
  const rows = await sql()`select distinct by_id from hx_comments where task_id = ${t.id}`;
  return [...new Set([t.ownerId, t.byId, ...t.watchers, ...rows.map((r) => String(r.by_id))].filter(Boolean))];
}
