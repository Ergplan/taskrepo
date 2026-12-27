import { cookies } from 'next/headers';
import { cache } from 'react';
import { Conflict, readDoc, writeDoc, type Doc } from './store';

export type User = {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'member';
  active: boolean;
  pass: string | null;
  sv: number;
  invite: string | null;
  inviteExp: number;
  fails: number;
  lockUntil: number;
  createdAt: number;
  phone?: string; // WhatsApp number, digits with country code
  mail?: boolean; // false once the person turns task emails off
  seenAt?: number; // when they last opened Activity
  cv?: number; // Claude connection version: raising it signs their Claude out
  claudeAt?: number; // when their Claude last connected
  checkAt?: number; // when their Claude last asked what changed
  bugs?: number; // points from the task-bug game
  bugAt?: number; // when they last caught the bug
  hx?: 'admin' | 'member'; // role on the Haldiram page: admin can add plants and people (Haldiram people always have one)
  site?: string; // for a client's own person on a project site: the id of the one project they may open (see lib/sites.ts)
  pages?: string[]; // client pages (such as 'haldiram') an admin has let this team member open; see lib/access.ts
};

export type Task = {
  id: string;
  title: string;
  details: string;
  assigneeId: string;
  createdById: string;
  priority: 'high' | 'normal' | 'low';
  project: string;
  due: string;
  status: 'open' | 'closed';
  createdAt: number;
  closedAt: number;
  closedById: string;
  update: string;
  rating?: { stars: number; note: string; byId: string; at: number }; // given by the assigner after the task is closed
  shout?: { note: string; byId: string; at: number }; // public praise for the work, given by an admin
  startedAt?: number; // set when someone marks it in progress
  repeat?: 'weekly' | 'monthly'; // closing it creates the next one
  nextId?: string; // the task its closing opened, so reopening and closing it again does not open a second one
  checklist?: Step[];
  comments?: Comment[];
  tagIds?: string[]; // teammates tagged so they know who is doing it: they see it under Tagged me and hear about comments and closing
  files?: TaskFile[]; // attached by the agent (or later by hand); the bytes live with the chat files in the private Blob store
};

export type TaskFile = { id: string; name: string; type: string; size: number; byId: string; at: number };

export type Step = { id: string; text: string; done: boolean };
export type Comment = { id: string; byId: string; text: string; at: number };

// A folder is a project or client name that tasks carry, plus how its tab looks. `logo` is the version of its uploaded image, 0 for none.
// apart: ids of look-alike clients a person has confirmed are different clients, so the app stops asking.
// logoTry: when a logo was last made for it automatically (a far-future value means never: someone removed it on purpose).
export type Folder = { id: string; name: string; color: number; party: boolean; logo: number; byId?: string; logoTry?: number; madeLogo?: boolean; apart?: string[] };

export type Message = { id: string; taskId: string; fromId: string; toId: string; text: string; at: number; readAt: number };

// `guests` are Haldiram's people: they sign in like everyone else but only ever see the Haldiram page, and the
// rest of the app never lists them, because everything else reads `users`.
// `staff` are clients' own people on project sites: each signs in like everyone else but only ever sees the one project
// named in their `site`. They are not Haldiram's people and not team members, so neither side of the app lists them.
export type State = { users: User[]; tasks: Task[]; messages: Message[]; folders: Folder[]; guests: User[]; staff: User[] };
const empty = (): State => ({ users: [], tasks: [], messages: [], folders: [], guests: [], staff: [] });

// Speed: everything is one document, and each server instance keeps the copy it last saw.
// A copy younger than FRESH_MS is used as it is; an older one is checked against storage first.
// Saves are conditional on the version, so a stale copy can never overwrite newer data.
const FRESH_MS = 10000;
const MARK = 'jw_w';
// Kept on globalThis so pages, actions and the Claude endpoint (bundled separately) share one copy per instance.
type Memo = (Doc<State> & { at: number }) | null;
const shared = globalThis as unknown as { __jwMemo?: Memo };
const memoNow = () => shared.__jwMemo ?? null;

async function load(force: boolean): Promise<Doc<State>> {
  const memo = memoNow();
  if (!force && memo && Date.now() - memo.at < FRESH_MS) return memo;
  let doc = await readDoc('state', empty, memo);
  if (!doc.etag) {
    // Nothing saved in the single document yet: carry over the first version's two documents.
    const [u, t] = await Promise.all([
      readDoc('users', () => ({ users: [] as User[] })),
      readDoc('tasks', () => ({ tasks: [] as Task[] })),
    ]);
    doc = { data: { users: u.data.users, tasks: t.data.tasks, messages: [], folders: [], guests: [], staff: [] }, etag: null };
  }
  doc.data.messages ??= [];
  doc.data.folders ??= [];
  doc.data.guests ??= [];
  doc.data.staff ??= [];
  const next = { ...doc, at: Date.now() };
  shared.__jwMemo = next;
  return next;
}

// The cookie records when this person last saved, so they always see their own change
// even if another server instance answers the next request.
export const getState = cache(async (): Promise<State> => {
  let mark = 0;
  try {
    mark = Number((await cookies()).get(MARK)?.value) || 0;
  } catch {}
  const memo = memoNow();
  return (await load(!!memo && mark > memo.at)).data;
});
export const getUsers = async () => (await getState()).users;
// For answers that would turn someone away (unknown link, wrong password, signed out): another server copy may have
// made the change a moment ago, so check storage itself before saying no.
export const freshUsers = async () => (await load(true)).data.users;
// Everyone who can sign in: the team and Haldiram's people.
export const getPeople = async () => { const s = await getState(); return [...s.users, ...s.guests, ...s.staff]; };
export const freshPeople = async () => { const s = (await load(true)).data; return [...s.users, ...s.guests, ...(s.staff ?? [])]; };
export const getTasks = async () => (await getState()).tasks;

// Setup happens once, so after the first yes the sign-in page needs no storage read.
let setupDone = false;
export async function hasUsers() {
  if (!setupDone) setupDone = (await getUsers()).length > 0;
  return setupDone;
}

// Saves from one server instance run one at a time, so they never collide with each other;
// a save that collides with another instance re-reads and tries again.
const queue = globalThis as unknown as { __jwTurn?: Promise<unknown> };
export function change<R>(edit: (state: State) => R): Promise<R> {
  const saving = (queue.__jwTurn ?? Promise.resolve()).then(() => changeNow(edit));
  queue.__jwTurn = saving.catch(() => {});
  return saving;
}

async function changeNow<R>(edit: (state: State) => R): Promise<R> {
  let fresh = false;
  for (let attempt = 0; ; attempt++) {
    const doc = await load(fresh);
    const draft = structuredClone(doc.data);
    let result: R;
    try {
      result = edit(draft);
    } catch (e) {
      if (fresh) throw e;
      fresh = true; // the copy may be a few seconds old: check storage before refusing
      continue;
    }
    let at: number;
    try {
      const etag = await writeDoc('state', draft, doc.etag);
      at = Date.now();
      shared.__jwMemo = { data: draft, etag, at };
    } catch (e) {
      if (!(e instanceof Conflict) || attempt >= 7) throw e;
      fresh = true;
      continue;
    }
    try {
      (await cookies()).set(MARK, String(at), { httpOnly: true, secure: !!process.env.VERCEL, sameSite: 'lax', path: '/', maxAge: 60 });
    } catch {}
    return result;
  }
}
export const changeUsers = <R>(edit: (users: User[]) => R) => change((state) => edit(state.users));
export const changeTasks = <R>(edit: (tasks: Task[]) => R) => change((state) => edit(state.tasks));

const zone = 'Asia/Kolkata';
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date());
export const shortDate = (when: string | number) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: zone, day: 'numeric', month: 'short' }).format(new Date(when));

export function dueState(due: string) {
  if (!due) return { label: 'No due date', late: false, soon: false };
  const days = Math.round((Date.parse(due) - Date.parse(today())) / 864e5);
  const label =
    days < -1 ? `Overdue by ${-days} days`
    : days === -1 ? 'Overdue by 1 day'
    : days === 0 ? 'Due today'
    : days === 1 ? 'Due tomorrow'
    : `Due ${shortDate(due)}`;
  return { label, late: days < 0, soon: days >= 0 && days <= 2 };
}
