import { randomBytes } from 'node:crypto';
import { PARTY } from './board';
import { change, dueState, type State, type Task, type TaskFile, type User } from './data';
import { notify, taskMail, type Mail } from './mail';
import { chatOn, clientKey, post } from './chat';
import { getState } from './data';
import { alikeMessage, lookalike } from './alike';

// The task changes that both the app's buttons and a person's Claude make, with the same rules and emails.
export class Refused extends Error {}
export const newId = () => randomBytes(6).toString('hex');
const clean = (value: unknown, max: number) => String(value ?? '').trim().slice(0, max);
export const involved = (task: Task, me: User) => task.assigneeId === me.id || task.createdById === me.id || me.role === 'admin';

export function tell(users: User[], from: User, task: Task, ids: string[], subject: string, lead: string, note?: Mail['note']): Mail[] {
  return ids.flatMap((id) => {
    const to = users.find((u) => u.id === id);
    return to ? [taskMail(to, from, { ...task }, subject, lead, note)] : [];
  });
}

function find(state: State, id: string) {
  const task = state.tasks.find((t) => t.id === id);
  if (!task) throw new Refused('That task no longer exists.');
  return task;
}

// The clients a task can belong to: the client folders, plus any name tasks already carry. New ones are added with + New client.
// Names that differ only in capitals or spaces are one client: the folder's spelling wins.
export const clientNames = (state: State) => {
  const seen = new Map<string, string>();
  for (const n of [PARTY, ...state.folders.map((f) => f.name), ...state.tasks.map((t) => t.project).filter(Boolean)]) {
    const k = n.replace(/\s+/g, ' ').trim().toLowerCase();
    if (!seen.has(k)) seen.set(k, n);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
};

export type Fields = { title: string; details: string; assigneeId: string; priority: Task['priority']; due: string; project: string; repeat?: Task['repeat']; tagIds?: string[] };

// Who may be tagged on a task: active teammates other than the person it is for, each once. `keep` are the people
// tagged already, who stay even if deactivated since. Up to 20.
export function checkTags(raw: unknown, state: State, assigneeId: string, keep: string[] = []): string[] {
  const list = Array.isArray(raw) ? raw : String(raw ?? '').split(',');
  const ids = [...new Set(list.map((v) => String(v ?? '').trim()).filter(Boolean))];
  return ids.filter((id) => id !== assigneeId && state.users.some((u) => u.id === id && (u.active || keep.includes(id)))).slice(0, 20);
}

// Everyone a task concerns: the person it is for, who assigned it, and who is tagged on it.
export const circle = (task: Task) => [...new Set([task.assigneeId, task.createdById, ...(task.tagIds ?? [])])];

const tagMails = (users: User[], me: User, task: Task, ids: string[]) => {
  const doer = ids.length ? (task.assigneeId === me.id ? me.name : users.find((u) => u.id === task.assigneeId)?.name ?? 'a teammate') : '';
  return tell(users, me, task, ids.filter((id) => id !== me.id), `${me.name} tagged you: ${task.title}`,
    `${me.name} tagged you on this task so you know ${doer} is doing it. Nothing for you to do; you'll hear about comments and when it closes.`);
};

// Checks what a person typed for a task. `keep` is the current assignee when editing: they may stay even if deactivated since.
// The client must be one that exists, so a typo never makes a new client.
export function checkFields(raw: Record<string, unknown>, state: State, keep = '', needClient = true): Fields {
  const users = state.users;
  const title = clean(raw.title, 200);
  if (title.length < 3) throw new Refused('Give the task a title.');
  const assigneeId = clean(raw.assigneeId, 40);
  if (!users.some((u) => u.id === assigneeId && (u.active || u.id === keep))) throw new Refused('Choose who the task is for.');
  const wanted = clean(raw.priority, 10);
  const due = clean(raw.due, 10);
  const repeat = clean(raw.repeat, 10);
  const named = clean(raw.project, 60).replace(/\s+/g, ' ');
  const project = named ? clientNames(state).find((n) => n.replace(/\s+/g, ' ').trim().toLowerCase() === named.toLowerCase()) : '';
  if (!named && needClient) throw new Refused('Choose the client for this task.');
  if (named && !project) throw new Refused(`"${named}" is not a client yet. Choose one from the list, or add it first with + New client.`);
  return {
    title,
    details: clean(raw.details, 4000),
    assigneeId,
    priority: wanted === 'high' || wanted === 'low' ? wanted : 'normal',
    due: /^\d{4}-\d{2}-\d{2}$/.test(due) && !Number.isNaN(Date.parse(due)) ? due : '',
    project: project ?? '',
    repeat: repeat === 'weekly' || repeat === 'monthly' ? repeat : undefined,
    ...(raw.tagIds !== undefined && raw.tagIds !== null ? { tagIds: checkTags(raw.tagIds, state, assigneeId) } : {}),
  };
}

export async function createTask(me: User, fields: Fields, steps: string[] = []) {
  const task: Task = {
    id: newId(), ...fields, createdById: me.id, status: 'open', createdAt: Date.now(), closedAt: 0, closedById: '', update: '',
    checklist: steps.map((text) => ({ id: newId(), text: clean(text, 200), done: false })).filter((s) => s.text),
  };
  if (!task.repeat) delete task.repeat;
  if (!task.tagIds?.length) delete task.tagIds;
  const users = await change((state) => {
    state.tasks.push(task);
    return state.users;
  });
  notify([...tell(users, me, task, [task.assigneeId], `${me.name} assigned you: ${task.title}`, `${me.name} assigned you a task.`), ...tagMails(users, me, task, task.tagIds ?? [])]);
  return task;
}

// Monthly repeats keep the day of the month, or the month's last day when it is shorter (31 Jan, then 28 or 29 Feb).
export const shift = (due: string, repeat: Task['repeat']) => {
  const d = new Date(`${due}T00:00:00Z`);
  if (repeat === 'monthly') {
    const day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + 1);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(day, last));
  } else d.setUTCDate(d.getUTCDate() + 7);
  return d.toISOString().slice(0, 10);
};

// Closing a repeating task opens the next one, due one week or one month after this one (or after today if it had no date).
export async function closeTask(me: User, id: string, rawUpdate: string) {
  const update = clean(rawUpdate, 4000);
  if (update.length < 3) throw new Refused('Write a short update before closing the task.');
  const { mails, next } = await change((state) => {
    const task = find(state, id);
    if (!involved(task, me)) throw new Refused('Only the assignee, the assigner or an admin can close this task.');
    if (task.status === 'closed') throw new Refused('That task is already closed.');
    Object.assign(task, { status: 'closed', closedAt: Date.now(), closedById: me.id, update });
    const mails = tell(state.users, me, task, circle(task), `Closed: ${task.title}`, `${me.name} closed this task with an update.`, { label: 'Closing update', text: update });
    let next: Task | null = null;
    // A repeating task opens its next one once: closed, reopened and closed again, the one already opened stands.
    if (task.repeat && !(task.nextId && state.tasks.some((t) => t.id === task.nextId))) {
      const base = task.due || new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 10);
      next = {
        ...structuredClone(task), id: newId(), status: 'open', createdAt: Date.now(), closedAt: 0, closedById: '', update: '', due: shift(base, task.repeat),
        checklist: (task.checklist ?? []).map((s) => ({ ...s, id: newId(), done: false })), comments: [],
      };
      delete next.rating;
      delete next.shout;
      delete next.startedAt;
      delete next.nextId;
      task.nextId = next.id;
      state.tasks.push(next);
    }
    return { mails, next };
  });
  notify(mails);
  return { next };
}

// Changes a task's details. Only what is given changes (a missing or null field keeps its value); the same checks as
// the form apply. Only the person who assigned it, or an admin, may change it. Emails the people it concerns.
export async function editTask(me: User, id: string, patch: Record<string, unknown>) {
  const mails = await change((state) => {
    const task = find(state, id);
    if (task.createdById !== me.id && me.role !== 'admin') throw new Refused('Only the person who assigned this task can change it.');
    if (task.status !== 'open') throw new Refused('That task is closed. Reopen it first to change its details.');
    const before = { ...task };
    const given = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== null && v !== undefined));
    const merged = { title: task.title, details: task.details, assigneeId: task.assigneeId, priority: task.priority, due: task.due, project: task.project, repeat: task.repeat ?? '', ...given };
    // A task needs a client; an old one without one may keep that until someone sets its client.
    const needClient = !!before.project || given.project !== undefined;
    const { tagIds: _ignored, ...fields } = checkFields(merged, state, task.assigneeId, needClient);
    Object.assign(task, fields);
    if (!task.repeat) delete task.repeat;
    // Whoever the task moves to is no longer just tagged on it.
    if (task.tagIds) task.tagIds = task.tagIds.filter((id) => id !== task.assigneeId);
    if (!task.tagIds?.length) delete task.tagIds;
    if (task.assigneeId !== before.assigneeId) {
      const taker = state.users.find((u) => u.id === task.assigneeId)?.name ?? 'someone else';
      return [
        ...tell(state.users, me, task, [task.assigneeId], `${me.name} assigned you: ${task.title}`, `${me.name} assigned you a task.`),
        ...tell(state.users, me, task, [before.assigneeId], `No longer yours: ${task.title}`, `${me.name} moved this task to ${taker}. You do not need to work on it.`),
      ];
    }
    const changed = task.title !== before.title || task.details !== before.details || task.due !== before.due || task.priority !== before.priority;
    return changed ? tell(state.users, me, task, [task.assigneeId], `Changed: ${task.title}`, `${me.name} changed this task. Check the details and the due date.`) : [];
  });
  notify(mails);
}

// Before a client is added or renamed: a name that looks like an existing client ("Lumex Tech" beside "Lumax") is
// refused unless the person has said it is a different client. Returns the look-alike folders' ids to remember as apart.
export function guardName(state: State, name: string, different: boolean, own = ''): string[] {
  const like = lookalike(name, clientNames(state).filter((n) => n !== own));
  if (!like || like.same) return [];
  if (!different) throw new Refused(alikeMessage(name, like.name));
  return state.folders.filter((f) => f.name === like.name).map((f) => f.id);
}

// Adds a new client folder (or finds the one with that name). Returns its name and, when it is new, its id.
export async function addClient(me: User, raw: string, different = false) {
  const name = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (name.length < 2) throw new Refused('Give the new client a name.');
  const color = [...name].reduce((n, ch) => n + ch.charCodeAt(0), 0) % 6;
  return change((state) => {
    const existing = clientNames(state).find((n) => n.toLowerCase() === name.toLowerCase());
    if (existing) return { name: existing, id: '', color };
    const apart = guardName(state, name, different);
    const id = newId();
    state.folders.push({ id, name, color, party: false, logo: 0, byId: me.id, logoTry: Date.now(), ...(apart.length ? { apart } : {}) });
    return { name, id, color };
  });
}

// Attaches a file (already saved in the store) to a task. Anyone on the team may, as with comments.
export async function attachFile(me: User, id: string, file: Omit<TaskFile, 'byId' | 'at'>) {
  await change((state) => {
    const task = find(state, id);
    const list = (task.files ??= []);
    if (list.some((f) => f.id === file.id)) return;
    if (list.length >= 30) throw new Refused('A task can have up to 30 files.');
    list.push({ ...file, byId: me.id, at: Date.now() });
  });
}

// Sets who is tagged on a task. The person it is for, who assigned it, or an admin can do it; anyone tagged can take
// themselves off. Newly tagged people get an email.
export async function tagTask(me: User, id: string, raw: unknown) {
  const mails = await change((state) => {
    const task = find(state, id);
    const before = task.tagIds ?? [];
    let next = checkTags(raw, state, task.assigneeId, before);
    if (!involved(task, me)) {
      if (!before.includes(me.id)) throw new Refused('Only the person it is for, who assigned it, or an admin can tag people on this task.');
      // Someone only tagged may take themselves off, nothing else.
      next = before.filter((x) => x !== me.id);
    }
    if (task.status !== 'open') throw new Refused('That task is closed. Reopen it first to tag people.');
    if (next.length) task.tagIds = next;
    else delete task.tagIds;
    return tagMails(state.users, me, task, next.filter((x) => !before.includes(x)));
  });
  notify(mails);
}

export async function startTask(me: User, id: string) {
  await change((state) => {
    const task = find(state, id);
    if (!involved(task, me)) throw new Refused('Only the assignee, the assigner or an admin can start this task.');
    if (task.status !== 'open') throw new Refused('That task is already closed.');
    task.startedAt = task.startedAt ? undefined : Date.now();
    if (!task.startedAt) delete task.startedAt;
  });
}

// Anyone on the team can comment. Everyone in the thread hears about it, except the person who wrote it.
export async function addComment(me: User, id: string, raw: string) {
  const text = clean(raw, 2000);
  if (text.length < 2) throw new Refused('Write your comment first.');
  const made = { id: newId(), at: Date.now(), project: '' };
  const mails = await change((state) => {
    const task = find(state, id);
    made.project = task.project;
    (task.comments ??= []).push({ id: made.id, byId: me.id, text, at: made.at });
    if (task.comments.length > 200) task.comments.splice(0, task.comments.length - 200);
    // Everyone in the thread hears about a new comment: the assignee, the assigner and anyone who has commented before.
    const thread = [...new Set([...circle(task), ...task.comments.map((c) => c.byId)])];
    return tell(state.users, me, task, thread, `${me.name} commented: ${task.title}`, `${me.name} commented on this task.`, { label: 'Comment', text });
  });
  notify(mails);
  // The comment also shows in the client's chat channel. The comment is saved either way.
  if (chatOn && made.project) {
    try {
      await post(await getState(), { id: `cm-${made.id}`, at: made.at, channel: clientKey(made.project), byId: me.id, body: text, taskId: id, kind: 'comment', files: [] });
    } catch (e) {
      console.error('chat: comment not mirrored', e);
    }
  }
}

export async function changeStep(me: User, id: string, op: 'add' | 'toggle' | 'remove', value: string) {
  await change((state) => {
    const task = find(state, id);
    if (!involved(task, me)) throw new Refused('Only the assignee, the assigner or an admin can change the checklist.');
    const list = (task.checklist ??= []);
    if (op === 'add') {
      const text = clean(value, 200);
      if (!text) throw new Refused('Write the step first.');
      if (list.length >= 30) throw new Refused('A task can have up to 30 steps.');
      list.push({ id: newId(), text, done: false });
    } else {
      const step = list.find((s) => s.id === value);
      if (!step) throw new Refused('That step no longer exists.');
      if (op === 'toggle') step.done = !step.done;
      else list.splice(list.indexOf(step), 1);
    }
  });
}

// What a person sees in Activity: things others did that concern them, newest first.
export type Event = { at: number; byId: string; taskId: string; title: string; text: string };
export function activityOf(state: State, me: User, limit = 60): Event[] {
  const out: Event[] = [];
  for (const t of state.tasks) {
    const mineToDo = t.assigneeId === me.id, mineGiven = t.createdById === me.id, tagged = !mineToDo && !mineGiven && !!t.tagIds?.includes(me.id);
    // Someone tagged on a task hears what happens to it: comments, and its closing.
    if (tagged && t.status === 'closed' && t.closedById !== me.id) out.push({ at: t.closedAt, byId: t.closedById, taskId: t.id, title: t.title, text: 'closed a task you are tagged on' });
    if (tagged) for (const c of t.comments ?? []) if (c.byId !== me.id) out.push({ at: c.at, byId: c.byId, taskId: t.id, title: t.title, text: `commented on a task you are tagged on: ${c.text.length > 70 ? `${c.text.slice(0, 69)}…` : c.text}` });
    if (mineToDo && t.createdById !== me.id) out.push({ at: t.createdAt, byId: t.createdById, taskId: t.id, title: t.title, text: `assigned you a task${t.due ? `, ${dueState(t.due).label.toLowerCase()}` : ''}` });
    if (mineGiven && t.status === 'closed' && t.closedById !== me.id) out.push({ at: t.closedAt, byId: t.closedById, taskId: t.id, title: t.title, text: 'closed a task you assigned' });
    if (mineToDo && t.rating && t.rating.byId !== me.id && t.status === 'closed' && t.rating.at >= t.closedAt) out.push({ at: t.rating.at, byId: t.rating.byId, taskId: t.id, title: t.title, text: `rated your work ${t.rating.stars} out of 5` });
    if (mineToDo && t.shout && t.shout.byId !== me.id && t.status === 'closed' && t.shout.at >= t.closedAt) out.push({ at: t.shout.at, byId: t.shout.byId, taskId: t.id, title: t.title, text: 'gave you a shout-out' });
    if (mineToDo || mineGiven) for (const c of t.comments ?? []) if (c.byId !== me.id) out.push({ at: c.at, byId: c.byId, taskId: t.id, title: t.title, text: `commented: ${c.text.length > 90 ? `${c.text.slice(0, 89)}…` : c.text}` });
  }
  return out.sort((a, b) => b.at - a.at).slice(0, limit);
}
export const unseenOf = (state: State, me: User) => activityOf(state, me, 99).filter((e) => e.at > (me.seenAt ?? 0)).length;
