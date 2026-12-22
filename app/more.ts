'use server';

import { randomBytes } from 'node:crypto';
import { redirect } from 'next/navigation';
import { requireUser } from '../lib/auth';
import { NONE, PARTY } from '../lib/board';
import { change, today } from '../lib/data';
import { notify, taskMail } from '../lib/mail';
import * as ops from '../lib/ops';
import { keepApart, repair } from '../lib/tidy';
import { Refused } from '../lib/ops';
import { readDoc, writeDoc } from '../lib/store';
import { makeLogo } from '../lib/logos';
import { after } from 'next/server';
import { clientOf, issueCode } from '../lib/claude';
import { renameClient } from '../lib/chat';
import { getState } from '../lib/data';

class Stop extends Error {}
const text = (form: FormData, key: string) => String(form.get(key) ?? '').trim();

function go(form: FormData, key: 'error' | 'done', message: string): never {
  const back = text(form, 'back');
  const url = new URL(back.startsWith('/') && !back.startsWith('//') ? back : '/', 'http://local');
  url.searchParams.delete('error');
  url.searchParams.delete('done');
  url.searchParams.set(key, message);
  redirect(url.pathname + url.search);
}

async function run(form: FormData, work: () => Promise<void>) {
  try {
    await work();
  } catch (e) {
    if (e instanceof Stop || e instanceof Refused) go(form, 'error', e.message);
    throw e;
  }
}

// The person who assigned a task rates the work once it is closed. Everyone sees the stars on the task.
export async function rateTask(form: FormData) {
  const me = await requireUser();
  await run(form, async () => {
    const stars = Number(text(form, 'stars'));
    if (![1, 2, 3, 4, 5].includes(stars)) throw new Stop('Choose one to five stars.');
    const note = text(form, 'note').slice(0, 200);
    const mails = await change((state) => {
      const task = state.tasks.find((t) => t.id === text(form, 'id'));
      if (!task) throw new Stop('That task no longer exists.');
      if (task.createdById !== me.id) throw new Stop('Only the person who assigned this task can rate it.');
      if (task.assigneeId === me.id) throw new Stop('You cannot rate your own work.');
      if (task.status !== 'closed') throw new Stop('Rate the work once the task is closed.');
      task.rating = { stars, note, byId: me.id, at: Date.now() };
      const to = state.users.find((u) => u.id === task.assigneeId);
      const shown = '★'.repeat(stars) + '☆'.repeat(5 - stars);
      return to ? [taskMail(to, me, { ...task }, `${shown} from ${me.name}: ${task.title}`, `${me.name} rated your work ${stars} out of 5. The whole team can see it.`, note ? { label: 'Comment', text: note } : undefined)] : [];
    });
    notify(mails);
  });
  go(form, 'done', 'Rating saved. The team can see it.');
}

// Only an admin gives a shout-out: a line of praise for a finished task that the whole team sees. An empty line takes it back.
export async function shoutTask(form: FormData) {
  const me = await requireUser();
  let done = 'Shout-out posted for the whole team.';
  await run(form, async () => {
    if (me.role !== 'admin') throw new Stop('Only an admin can give a shout-out.');
    const note = text(form, 'note').slice(0, 200);
    const mails = await change((state) => {
      const task = state.tasks.find((t) => t.id === text(form, 'id'));
      if (!task) throw new Stop('That task no longer exists.');
      if (task.assigneeId === me.id) throw new Stop('You cannot give yourself a shout-out.');
      if (task.status !== 'closed') throw new Stop('Give a shout-out once the task is closed.');
      if (!note) {
        delete task.shout;
        done = 'Shout-out removed.';
        return [];
      }
      task.shout = { note, byId: me.id, at: Date.now() };
      const to = state.users.find((u) => u.id === task.assigneeId);
      return to ? [taskMail(to, me, { ...task }, `Shout-out from ${me.name}: ${task.title}`, `${me.name} gave you a shout-out. The whole team can see it.`, { label: 'Shout-out', text: note })] : [];
    });
    notify(mails);
  });
  go(form, 'done', done);
}

const kindOf = (b: Buffer) =>
  b.subarray(0, 4).toString('hex') === '89504e47' ? 'image/png'
  : b.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'image/jpeg'
  : b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' ? 'image/webp'
  : '';

const kindOf2 = kindOf;

async function logoOf(form: FormData) {
  const file = form.get('logo');
  if (!file || typeof file === 'string' || !file.size) return null;
  if (file.size > 300_000) throw new Stop('Use a logo image under 300 KB.');
  const bytes = Buffer.from(await file.arrayBuffer());
  const type = kindOf2(bytes);
  if (!type) throw new Stop('Use a PNG, JPG or WebP image for the logo.');
  return { type, data: bytes.toString('base64') };
}

async function storeLogo(id: string, image: { type: string; data: string }) {
  const doc = await readDoc(`logo-${id}`, () => ({ type: '', data: '' }));
  await writeDoc(`logo-${id}`, image, doc.etag);
  await change((state) => {
    const folder = state.folders.find((f) => f.id === id);
    if (folder) folder.logo = Date.now();
  });
}

const colorOf = (form: FormData) => Math.min(5, Math.max(0, Math.trunc(Number(text(form, 'color'))) || 0));

// Anyone can add a client: it becomes a folder that tasks go into.
export async function createFolder(form: FormData) {
  const me = await requireUser();
  const name = text(form, 'name').replace(/\s+/g, ' ').slice(0, 60);
  await run(form, async () => {
    if (name.length < 2 || name === NONE) throw new Stop('Give the client a name.');
    const image = await logoOf(form);
    const id = await change((state) => {
      const taken = state.folders.some((f) => f.name.toLowerCase() === name.toLowerCase()) || state.tasks.some((t) => t.project.toLowerCase() === name.toLowerCase());
      if (taken) throw new Stop(`There is already a client called ${name}.`);
      const apart = ops.guardName(state, name, text(form, 'different') === 'on');
      const id = randomBytes(6).toString('hex');
      state.folders.push({ id, name, color: colorOf(form), party: false, logo: 0, byId: me.id, ...(image ? {} : { logoTry: Date.now() }), ...(apart.length ? { apart } : {}) });
      return id;
    });
    if (image) await storeLogo(id, image);
    else {
      const color = colorOf(form);
      after(() => makeLogo(id, name, color).catch(() => {}));
    }
  });
  redirect(`/?project=${encodeURIComponent(name)}&done=${encodeURIComponent(`${name} added. Assign its first task.`)}`);
}

// An admin, or whoever added the client, sets how its tab looks, renames it, or removes it once it is empty.
export async function saveFolder(form: FormData) {
  const me = await requireUser();
  const name = text(form, 'name').slice(0, 60);
  let to = name;
  let done = 'Folder saved.';
  const wish: { remake?: { id: string; name: string; color: number } } = {};
  await run(form, async () => {
    if (!name || name === NONE) throw new Stop('Open a named folder first.');
    const image = await logoOf(form);
    const rename = text(form, 'rename').replace(/\s+/g, ' ').slice(0, 60);
    const drop = text(form, 'remove') === 'on';
    const id = await change((state) => {
      let folder = state.folders.find((f) => f.name === name);
      if (me.role !== 'admin' && folder?.byId !== me.id) throw new Stop('Only an admin or the person who added this client can change it.');
      if (!folder) state.folders.push((folder = { id: randomBytes(6).toString('hex'), name, color: 0, party: false, logo: 0 }));
      if (drop) {
        if (state.tasks.some((t) => t.project === name)) throw new Stop('Move or delete its tasks before removing this client.');
        state.folders.splice(state.folders.indexOf(folder), 1);
        to = '';
        done = `${name} removed.`;
        return '';
      }
      Object.assign(folder, { color: colorOf(form) });
      if (me.role === 'admin') folder.party = text(form, 'party') === 'on';
      if (text(form, 'drop') === 'on') Object.assign(folder, { logo: 0, madeLogo: false, logoTry: 8e15 });
      if (text(form, 'make') === 'on') wish.remake = { id: folder.id, name: folder.name, color: folder.color };
      if (rename && rename !== name) {
        if (rename.length < 2 || rename === NONE) throw new Stop('Give the client a name.');
        if (ops.clientNames(state).some((n) => n !== name && n.toLowerCase() === rename.toLowerCase())) throw new Stop(`There is already a client called ${rename}.`);
        const apart = ops.guardName(state, rename, text(form, 'different') === 'on', name);
        if (apart.length) folder.apart = [...new Set([...(folder.apart ?? []), ...apart])];
        for (const t of state.tasks) if (t.project === name) t.project = rename;
        folder.name = to = rename;
        done = `Renamed to ${rename}.`;
      }
      return folder.id;
    });
    if (to && to !== name) await renameClient(await getState(), name, to).catch((e) => console.error('chat: channel not renamed', e));
    if (image && id) await storeLogo(id, image);
    else if (wish.remake) {
      const r = wish.remake;
      done = 'Folder saved. A new logo is being made and shows in a few seconds.';
      after(() => makeLogo(r.id, r.name, r.color, true).catch(() => {}));
    }
  });
  if (text(form, 'back').startsWith('/clients')) redirect(`/clients?done=${encodeURIComponent(done)}`);
  redirect(`/?${to ? `project=${encodeURIComponent(to)}&` : ''}done=${encodeURIComponent(done)}`);
}

// An admin, or whoever added the client, deletes it. Its tasks move to General or to another client;
// only an admin can delete the tasks along with it. Its chat goes with its tasks when they move to another client.
export async function deleteClient(form: FormData) {
  const me = await requireUser();
  const name = text(form, 'name').slice(0, 60);
  const fate = text(form, 'fate');
  let done = '';
  await run(form, async () => {
    if (!name || name === NONE) throw new Stop('Open a named client first.');
    if (name === PARTY) throw new Stop('Celebrations is built in and cannot be deleted.');
    if (text(form, 'sure') !== 'on') throw new Stop('Tick the box to confirm you want to delete this client.');
    let to = '';
    let count = 0;
    await change((state) => {
      const folder = state.folders.find((f) => f.name === name);
      if (!folder && !state.tasks.some((t) => t.project === name)) throw new Stop('That client no longer exists.');
      if (me.role !== 'admin' && folder?.byId !== me.id) throw new Stop('Only an admin or the person who added this client can delete it.');
      const own = state.tasks.filter((t) => t.project === name);
      count = own.length;
      if (fate === 'delete') {
        if (me.role !== 'admin' && own.length) throw new Stop('Only an admin can delete a client together with its tasks.');
        const ids = new Set(own.map((t) => t.id));
        state.tasks = state.tasks.filter((t) => !ids.has(t.id));
        for (const message of state.messages) if (ids.has(message.taskId)) message.taskId = '';
      } else if (fate === 'move') {
        const wanted = text(form, 'moveto');
        to = ops.clientNames(state).find((n) => n === wanted && n !== name) ?? '';
        if (!to) throw new Stop('Choose the client its tasks should move to.');
        for (const t of own) t.project = to;
      } else for (const t of own) t.project = '';
      if (folder) state.folders.splice(state.folders.indexOf(folder), 1);
    });
    if (to) await renameClient(await getState(), name, to).catch((e) => console.error('chat: channel not moved', e));
    const what = count === 1 ? '1 task' : `${count} tasks`;
    done = !count ? `${name} deleted.` : fate === 'delete' ? `${name} and its ${what} deleted.` : `${name} deleted. Its ${what} moved to ${to || 'General'}.`;
  });
  redirect(`/clients?done=${encodeURIComponent(done)}`);
}

export async function startTask(form: FormData) {
  const me = await requireUser();
  await run(form, () => ops.startTask(me, text(form, 'id')));
  go(form, 'done', 'Saved.');
}

export async function tagTask(form: FormData) {
  const me = await requireUser();
  const tags = form.getAll('tagIds').map(String);
  const leaving = text(form, 'leave') === '1';
  await run(form, () => ops.tagTask(me, text(form, 'id'), leaving ? [] : tags));
  go(form, 'done', leaving ? 'You are no longer tagged on that task.' : tags.length ? 'Tagged. They have been told who is doing it.' : 'No one is tagged on that task now.');
}

export async function commentTask(form: FormData) {
  const me = await requireUser();
  await run(form, () => ops.addComment(me, text(form, 'id'), text(form, 'text')));
  go(form, 'done', 'Comment posted.');
}

export async function stepTask(form: FormData) {
  const me = await requireUser();
  const op = text(form, 'op');
  await run(form, () => ops.changeStep(me, text(form, 'id'), op === 'toggle' || op === 'remove' ? op : 'add', op === 'add' ? text(form, 'text') : text(form, 'step')));
  go(form, 'done', op === 'add' ? 'Step added.' : op === 'remove' ? 'Step removed.' : 'Saved.');
}

// Opening Activity marks everything there as seen.
export async function markSeen() {
  const me = await requireUser();
  await change((state) => {
    const u = state.users.find((x) => x.id === me.id);
    if (u) u.seenAt = Date.now();
  });
}

// An admin drags a sticky note onto another client's column to file it there (for tasks put under the wrong client).
export async function moveToClient(taskId: string, key: string): Promise<{ ok: boolean; text: string }> {
  const me = await requireUser();
  if (me.role !== 'admin') return { ok: false, text: 'Only an admin can move tasks between clients.' };
  try {
    return await change((state) => {
      const task = state.tasks.find((t) => t.id === String(taskId));
      if (!task) throw new Refused('That task no longer exists.');
      const wanted = String(key ?? '');
      const project = wanted === NONE ? '' : ops.clientNames(state).find((n) => n === wanted);
      if (project === undefined) throw new Refused('That client no longer exists.');
      if (task.project === project) return { ok: true, text: `Already under ${project || 'General'}.` };
      task.project = project;
      return { ok: true, text: `Moved "${task.title}" to ${project || 'General'}.` };
    });
  } catch (e) {
    if (e instanceof Refused) return { ok: false, text: e.message };
    throw e;
  }
}

// The task-bug game: dropping the bug in the bin scores 10, or 20 if it was in stealth.
// One catch per 20 seconds per person, so points cannot be farmed by script.
export async function catchBug(): Promise<{ ok: boolean; points: number }> {
  const me = await requireUser();
  return change((state) => {
    const u = state.users.find((x) => x.id === me.id);
    if (!u) return { ok: false, points: 0 };
    if (u.bugAt && Date.now() - u.bugAt < 20_000) return { ok: false, points: u.bugs ?? 0 };
    u.bugAt = Date.now();
    const now = today();
    const stealth = state.tasks.some((t) => t.status === 'open' && t.assigneeId === u.id && t.due && t.due <= now);
    u.bugs = (u.bugs ?? 0) + (stealth ? 20 : 10);
    return { ok: true, points: u.bugs };
  });
}

// Signs this person's Claude out: every token it holds stops working.
export async function disconnectClaude(form: FormData) {
  const me = await requireUser();
  await change((state) => {
    const u = state.users.find((x) => x.id === me.id);
    if (u) {
      u.cv = (u.cv ?? 0) + 1;
      delete u.claudeAt;
    }
  });
  go(form, 'done', 'Your Claude is disconnected. Connect it again any time.');
}

// The person allowed (or refused) their Claude on the connect page. Claude gets a one-time code back.
export async function allowClaude(form: FormData) {
  const me = await requireUser();
  const clientId = text(form, 'client_id');
  const redirectUri = text(form, 'redirect_uri');
  const client = clientOf(clientId);
  if (!client || !client.returns(redirectUri)) redirect('/account?error=' + encodeURIComponent('That connection request was not from Claude.'));
  const back = new URL(redirectUri);
  if (text(form, 'state')) back.searchParams.set('state', text(form, 'state'));
  if (text(form, 'deny')) back.searchParams.set('error', 'access_denied');
  else back.searchParams.set('code', issueCode(me, clientId, redirectUri, text(form, 'code_challenge')));
  redirect(back.toString());
}

// An admin repairs the client mix-ups the data check found (same client spelled two ways, tasks without a folder).
export async function tidyData(form: FormData) {
  const me = await requireUser();
  if (me.role !== 'admin') redirect(`/clients?error=${encodeURIComponent('Only an admin can repair the data.')}`);
  void form;
  const found = await repair();
  const fixed = found.filter((f) => f.fixed).length, left = found.length - fixed;
  const done = !found.length ? 'Nothing to repair.' : `${fixed} ${fixed === 1 ? 'thing' : 'things'} repaired.${left ? ` ${left} still need a person to decide (listed below).` : ''}`;
  redirect(`/clients?done=${encodeURIComponent(done)}`);
}

export async function apartClients(form: FormData) {
  const me = await requireUser();
  if (me.role !== 'admin') redirect(`/clients?error=${encodeURIComponent('Only an admin can do that.')}`);
  await keepApart(text(form, 'a'), text(form, 'b'));
  redirect(`/clients?done=${encodeURIComponent('Noted: they are different clients.')}`);
}
