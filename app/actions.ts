'use server';
import { chatOn, dmKey, post } from '../lib/chat';

import { randomBytes } from 'node:crypto';
import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { NONE } from '../lib/board';
import { makeLogo } from '../lib/logos';
import { checkPassword, endSession, hashPassword, newToken, requireUser, sameText, startSession } from '../lib/auth';
import { change, changeTasks, changeUsers, freshPeople, getPeople, getState, shortDate, type Task, type User } from '../lib/data';
import { linkMail, mailOn, notify } from '../lib/mail';
import * as ops from '../lib/ops';
import { checkFields, clientNames, involved, Refused, tell } from '../lib/ops';

class Stop extends Error {}

const WEEK = 7 * 864e5;
const newId = () => randomBytes(6).toString('hex');
const text = (form: FormData, key: string) => String(form.get(key) ?? '').trim();

function go(back: string, key: 'error' | 'done', message: string): never {
  const url = new URL(back, 'http://local');
  url.searchParams.delete('error');
  url.searchParams.delete('done');
  url.searchParams.set(key, message);
  redirect(url.pathname + url.search);
}

function backOf(form: FormData) {
  const back = text(form, 'back');
  return back.startsWith('/') && !back.startsWith('//') ? back : '/';
}

async function run(back: string, work: () => Promise<void>) {
  try {
    await work();
  } catch (e) {
    if (e instanceof Stop || e instanceof Refused) go(back, 'error', e.message);
    throw e;
  }
}

function personFields(form: FormData) {
  const name = text(form, 'name').slice(0, 80);
  const email = text(form, 'email').toLowerCase().slice(0, 160);
  if (name.length < 2) throw new Stop('Enter the person’s name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Stop('Enter a valid email address.');
  return { name, email };
}

function passwordField(form: FormData) {
  const password = String(form.get('password') ?? '');
  if (password.length < 6) throw new Stop('Use a password of at least 6 characters.');
  if (password !== String(form.get('confirm') ?? '')) throw new Stop('The two passwords do not match.');
  return password;
}

function phoneField(form: FormData) {
  const raw = text(form, 'phone');
  if (!raw) return '';
  let digits = raw.replace(/\D/g, '');
  if (digits.length === 10) digits = `91${digits}`;
  if (digits.length < 11 || digits.length > 15) throw new Stop('Enter the WhatsApp number with its country code, like +91 98765 43210.');
  return digits;
}

function newUser(name: string, email: string, role: User['role']): User {
  return { id: newId(), name, email, role, active: true, pass: null, sv: 1, invite: null, inviteExp: 0, fails: 0, lockUntil: 0, createdAt: Date.now() };
}

function findTask(tasks: Task[], form: FormData) {
  const task = tasks.find((t) => t.id === text(form, 'id'));
  if (!task) throw new Stop('That task no longer exists.');
  return task;
}

export async function setup(form: FormData) {
  await run('/setup', async () => {
    const code = process.env.SETUP_CODE;
    if (!code || !sameText(text(form, 'code'), code)) throw new Stop('That setup code is not right.');
    const person = personFields(form);
    const pass = hashPassword(passwordField(form));
    const user = await changeUsers((users) => {
      if (users.length) throw new Stop('Setup is already done. Sign in instead.');
      const admin = { ...newUser(person.name, person.email, 'admin'), pass };
      users.push(admin);
      return admin;
    });
    await startSession(user);
  });
  redirect('/');
}

// Wrong attempts are counted in memory, not in storage, so guessing passwords cannot use up storage writes.
const strikes = new Map<string, { count: number; until: number }>();

export async function login(form: FormData) {
  const email = text(form, 'email').toLowerCase();
  const strike = strikes.get(email) ?? { count: 0, until: 0 };
  // The Haldiram page has its own sign-in window; anyone (jouleWise or Haldiram) who signs in there goes back to that page.
  const hx = text(form, 'to') === 'haldiram';
  const task = /^[a-z0-9]{6,40}$/i.test(text(form, 'task')) ? text(form, 'task') : '';
  const hxHome = `/haldiram${task ? `?task=${task}` : ''}`;
  const again = hx ? `/haldiram/login${task ? `?task=${task}` : ''}` : text(form, 'next').startsWith('/oauth/authorize?') ? `/login?next=${encodeURIComponent(text(form, 'next'))}` : '/login';
  if (strike.until > Date.now()) go(again, 'error', 'Too many wrong attempts. Try again in 15 minutes.');
  const password = String(form.get('password') ?? '');
  const match = (users: User[]) => users.find((u) => u.email === email && u.active && checkPassword(password, u.pass));
  // A password set a moment ago on another server copy may not be in this copy yet, so check storage before refusing.
  const user = match(await getPeople()) ?? match(await freshPeople());
  if (!user) {
    if (strikes.size > 5000) strikes.clear();
    strikes.set(email, strike.count >= 7 ? { count: 0, until: Date.now() + 15 * 60e3 } : { count: strike.count + 1, until: 0 });
    go(again, 'error', 'Email or password is incorrect.');
  }
  strikes.delete(email);
  await startSession(user);
  const next = text(form, 'next');
  if (hx || (await getState()).guests.some((g) => g.id === user.id)) redirect(hxHome);
  redirect(next.startsWith('/oauth/authorize?') ? next : '/');
}

export async function logout(form?: FormData) {
  await endSession();
  redirect(form?.get('to') === 'haldiram' ? '/haldiram/login' : '/login');
}

export async function acceptInvite(form: FormData) {
  const token = text(form, 'token');
  let guest = false;
  await run(`/invite/${encodeURIComponent(token)}`, async () => {
    const pass = hashPassword(passwordField(form));
    const user = await change((state) => {
      const valid = (x: User) => x.active && x.invite && sameText(x.invite, token) && x.inviteExp > Date.now();
      const u = state.users.find(valid) ?? state.guests.find(valid);
      if (!u) throw new Stop('This link has expired or was already used. Ask an admin for a new one.');
      guest = state.guests.includes(u);
      Object.assign(u, { pass, invite: null, sv: u.sv + 1, fails: 0, lockUntil: 0 });
      return u;
    });
    await startSession(user);
  });
  redirect(guest ? '/haldiram' : '/');
}

export async function addMember(form: FormData) {
  const me = await requireUser();
  if (me.role !== 'admin') redirect('/');
  let name = '';
  let sent = '';
  await run('/team', async () => {
    const person = personFields(form);
    name = person.name;
    const role = text(form, 'role') === 'admin' ? 'admin' : 'member';
    const phone = phoneField(form);
    const added = await change((state) => {
      if (state.users.some((u) => u.email === person.email)) throw new Stop('Someone with that email is already on the team.');
      if (state.guests.some((u) => u.email === person.email)) throw new Stop('That email belongs to someone on the Haldiram page.');
      const user = { ...newUser(person.name, person.email, role), phone, invite: newToken(), inviteExp: Date.now() + WEEK };
      state.users.push(user);
      return user;
    });
    notify([linkMail(added, me, added.invite, shortDate(added.inviteExp))]);
    sent = mailOn ? `Their sign-in link is on its way to ${added.email}. You can also copy it below.` : 'Send them their sign-in link.';
  });
  go('/team', 'done', `Added ${name}. ${sent}`);
}

export async function changeMember(form: FormData) {
  const me = await requireUser();
  if (me.role !== 'admin') redirect('/');
  const op = text(form, 'op');
  let done = 'Saved.';
  await run('/team', async () => {
    const linked = await changeUsers((users) => {
      const u = users.find((x) => x.id === text(form, 'id'));
      if (!u) throw new Stop('That person is no longer on the team.');
      if (op === 'link') {
        if (!u.active) throw new Stop('Reactivate this person before creating a link.');
        const token = newToken();
        Object.assign(u, { invite: token, inviteExp: Date.now() + WEEK });
        done = mailOn ? `New link for ${u.name} is on its way to ${u.email}. You can also copy it below.` : `New sign-in link ready for ${u.name}.`;
        return { user: { ...u }, token };
      } else if (u.id === me.id) throw new Stop('Ask another admin to change your own access.');
      else if (op === 'admin' || op === 'member') u.role = op;
      else if (op === 'deactivate') Object.assign(u, { active: false, invite: null, sv: u.sv + 1 });
      else if (op === 'activate') u.active = true;
      return null;
    });
    if (linked) notify([linkMail(linked.user, me, linked.token, shortDate(linked.user.inviteExp))]);
  });
  go('/team', 'done', done);
}

const fieldsOf = (form: FormData) => Object.fromEntries(['title', 'details', 'assigneeId', 'priority', 'due', 'project', 'repeat'].map((k) => [k, form.get(k)]));

// A new task needs a client. One that does not exist yet can be named in the form ("+ New client…"): it is added as a
// client folder first (with a logo made for it, as + New client does), unless it turns out to exist already.
export async function createTask(form: FormData) {
  const me = await requireUser();
  const back = backOf(form);
  let made = '';
  await run(back, async () => {
    const steps = String(form.get('steps') ?? '').split('\n').map((line) => line.trim()).filter(Boolean).slice(0, 30);
    const raw = fieldsOf(form) as Record<string, unknown>;
    if (raw.project === '__new') {
      const name = text(form, 'newClient').replace(/\s+/g, ' ').slice(0, 60);
      if (name.length < 2 || name === NONE) throw new Stop('Give the new client a name.');
      // The rest of the form is checked first, so a client is never added for a task that is then refused.
      checkFields({ ...raw, project: '' }, await getState());
      const color = [...name].reduce((n, ch) => n + ch.charCodeAt(0), 0) % 6;
      const added = await change((state) => {
        const existing = clientNames(state).find((n) => n.toLowerCase() === name.toLowerCase());
        if (existing) return { name: existing, id: '' };
        const id = randomBytes(6).toString('hex');
        state.folders.push({ id, name, color, party: false, logo: 0, byId: me.id, logoTry: Date.now() });
        return { name, id };
      });
      raw.project = added.name;
      if (added.id) {
        made = added.name;
        after(() => makeLogo(added.id, added.name, color).catch(() => {}));
      }
    }
    if (!String(raw.project ?? '').trim()) throw new Stop('Choose the client for this task, or pick + New client… to add one.');
    await ops.createTask(me, checkFields(raw, await getState()), steps);
  });
  go(back, 'done', made ? `Task assigned, and ${made} added as a new client.` : 'Task assigned.');
}

export async function editTask(form: FormData) {
  const me = await requireUser();
  const back = backOf(form);
  await run(back, async () => {
    const mails = await change((state) => {
      const task = findTask(state.tasks, form);
      if (task.createdById !== me.id && me.role !== 'admin') throw new Stop('Only the person who assigned this task can change it.');
      const before = { ...task };
      Object.assign(task, checkFields(fieldsOf(form), state, task.assigneeId));
      if (!task.repeat) delete task.repeat;
      if (task.status !== 'open') return [];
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
  });
  go(back, 'done', 'Task updated.');
}

export async function closeTask(form: FormData) {
  const me = await requireUser();
  const back = backOf(form);
  let done = 'Task closed with your update.';
  await run(back, async () => {
    const { next } = await ops.closeTask(me, text(form, 'id'), text(form, 'update'));
    if (next) done += ` The next one is open, due ${shortDate(next.due)}.`;
  });
  go(back, 'done', done);
}

export async function reopenTask(form: FormData) {
  const me = await requireUser();
  const back = backOf(form);
  await run(back, async () => {
    const mails = await change((state) => {
      const task = findTask(state.tasks, form);
      if (!involved(task, me)) throw new Stop('Only the assignee, the assigner or an admin can reopen this task.');
      if (task.status === 'open') return [];
      Object.assign(task, { status: 'open', closedAt: 0 });
      return tell(state.users, me, task, [task.assigneeId, task.createdById], `Reopened: ${task.title}`, `${me.name} reopened this task. It is open again.`);
    });
    notify(mails);
  });
  go(back, 'done', 'Task reopened.');
}

export async function deleteTask(form: FormData) {
  const me = await requireUser();
  const back = backOf(form);
  await run(back, async () => {
    if (me.role !== 'admin') throw new Stop('Only an admin can delete a task.');
    await change((state) => {
      const task = findTask(state.tasks, form);
      state.tasks.splice(state.tasks.indexOf(task), 1);
      for (const message of state.messages) if (message.taskId === task.id) message.taskId = '';
    });
  });
  go(back === `/?task=${text(form, 'id')}` ? '/' : back, 'done', 'Task deleted.');
}

export async function saveMember(form: FormData) {
  const me = await requireUser();
  if (me.role !== 'admin') redirect('/');
  await run('/team', async () => {
    const name = text(form, 'name').slice(0, 80);
    if (name.length < 2) throw new Stop('Enter the person’s name.');
    const phone = phoneField(form);
    await changeUsers((users) => {
      const u = users.find((x) => x.id === text(form, 'id'));
      if (!u) throw new Stop('That person is no longer on the team.');
      Object.assign(u, { name, phone });
    });
  });
  go('/team', 'done', 'Details saved.');
}

export async function saveProfile(form: FormData) {
  const me = await requireUser();
  await run('/account', async () => {
    const phone = phoneField(form);
    await changeUsers((users) => {
      const u = users.find((x) => x.id === me.id);
      if (u) u.phone = phone;
    });
  });
  go('/account', 'done', 'WhatsApp number saved.');
}

export async function saveMail(form: FormData) {
  const me = await requireUser();
  const on = text(form, 'mail') === 'on';
  await changeUsers((users) => {
    const u = users.find((x) => x.id === me.id);
    if (u) u.mail = on;
  });
  go('/account', 'done', on ? 'Task emails are on.' : 'Task emails are off.');
}

export async function sendMessage(form: FormData) {
  const me = await requireUser();
  const back = backOf(form);
  await run(back, async () => {
    const body = text(form, 'text').slice(0, 2000);
    if (body.length < 2) throw new Stop('Write your message first.');
    const toId = text(form, 'toId');
    const taskId = text(form, 'taskId');
    if (chatOn) {
      const state = await getState();
      if (toId === me.id || !state.users.some((u) => u.id === toId && u.active)) throw new Stop('Choose who the message is for.');
      await post(state, { channel: dmKey(me.id, toId), byId: me.id, body, taskId: state.tasks.some((t) => t.id === taskId) ? taskId : '', kind: 'msg', files: [] });
      return;
    }
    await change((state) => {
      if (toId === me.id || !state.users.some((u) => u.id === toId && u.active)) throw new Stop('Choose who the message is for.');
      state.messages.push({ id: newId(), taskId: state.tasks.some((t) => t.id === taskId) ? taskId : '', fromId: me.id, toId, text: body, at: Date.now(), readAt: 0 });
      if (state.messages.length > 3000) state.messages.splice(0, state.messages.length - 3000);
    });
  });
  if (text(form, 'quiet')) redirect(back);
  go(back, 'done', 'Message sent. They will see it under Messages.');
}

// Called by the Messages page when a conversation is on screen.
export async function markRead(withId: string) {
  const me = await requireUser();
  const from = String(withId);
  const unread = (m: { toId: string; fromId: string; readAt: number }) => m.toId === me.id && m.fromId === from && !m.readAt;
  if (!(await getState()).messages.some(unread)) return;
  await change((state) => {
    for (const message of state.messages) if (unread(message)) message.readAt = Date.now();
  });
}

export async function changePassword(form: FormData) {
  const me = await requireUser();
  await run('/account', async () => {
    if (!checkPassword(String(form.get('current') ?? ''), me.pass)) throw new Stop('Your current password is not right.');
    const pass = hashPassword(passwordField(form));
    const user = await changeUsers((users) => {
      const u = users.find((x) => x.id === me.id);
      if (!u) throw new Stop('Your account no longer exists.');
      Object.assign(u, { pass, sv: u.sv + 1 });
      return u;
    });
    await startSession(user);
  });
  go('/account', 'done', 'Password changed. Other devices are signed out.');
}
