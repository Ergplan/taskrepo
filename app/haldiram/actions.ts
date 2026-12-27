'use server';
import { randomBytes } from 'node:crypto';
import { redirect } from 'next/navigation';
import { checkPassword, hashPassword, newToken, startSession } from '../../lib/auth';
import { sql } from '../../lib/chat';
import { change, getState, shortDate, type User } from '../../lib/data';
import { notify, type Mail } from '../../lib/mail';
import { audience, hxMail, hxMe, log, newId, peopleOf, pretty, ready, site, snapshot, STATUS, WITH, type HxTask, type Me, type Status } from '../../lib/hx';

class Stop extends Error {}
const text = (form: FormData, key: string, max = 4000) => String(form.get(key) ?? '').replace(/\r\n?/g, '\n').trim().slice(0, max);
const day = (form: FormData, key: string) => {
  const v = text(form, key, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : '';
};
const backOf = (form: FormData) => {
  const b = text(form, 'back', 300);
  return b.startsWith('/haldiram') ? b : '/haldiram';
};
function go(back: string, key: 'error' | 'done', message: string): never {
  const url = new URL(back, 'http://local');
  url.searchParams.delete('error');
  url.searchParams.delete('done');
  url.searchParams.set(key, message);
  redirect(`${url.pathname}${url.search}`);
}
async function run(form: FormData, work: (me: Me) => Promise<string>) {
  const me = await hxMe();
  const back = backOf(form);
  let said = '';
  try {
    await ready();
    said = await work(me);
  } catch (e) {
    if (e instanceof Stop) go(back, 'error', e.message);
    throw e;
  }
  go(back, 'done', said);
}
const admin = (me: Me) => {
  if (!me.admin) throw new Stop('Only an admin of this page can do that.');
};
async function task(id: string) {
  const t = (await snapshot()).tasks.find((x) => x.id === id);
  if (!t) throw new Stop('That task no longer exists.');
  return t;
}
// Tells everyone following a task what changed, with one line of detail.
async function tell(t: HxTask, me: Me, subject: string, lead: string, note?: Mail['note'], extra: string[] = []) {
  const state = await getState();
  const people = peopleOf(state).filter((p) => p.active);
  const snap = await snapshot();
  const plant = snap.plants.find((p) => p.id === t.plantId)?.name ?? '';
  const ids = [...new Set([...(await audience(t)), ...extra])];
  notify(ids.flatMap((id) => {
    const to = people.find((p) => p.id === id);
    return to ? [hxMail(to.user, me.user, `${subject}: ${t.title} (${plant})`, lead, t.title, [plant, STATUS[t.status], t.due ? `Due ${pretty(t.due)}` : ''].filter(Boolean).join(', '), note, t.id)] : [];
  }));
}

// Plants and categories: admins only.
export async function addPlant(form: FormData) {
  await run(form, async (me) => {
    admin(me);
    const name = text(form, 'name', 60);
    if (name.length < 2) throw new Stop('Give the plant a name.');
    const db = sql();
    if ((await db`select 1 from hx_plants where lower(name) = ${name.toLowerCase()}`).length) throw new Stop(`${name} is already on the list.`);
    const sort = Number((await db`select coalesce(max(sort), 0) + 1 as n from hx_plants`)[0].n);
    await db`insert into hx_plants ${db({ id: newId(), name, location: text(form, 'location', 120), sort, at: Date.now() })}`;
    return `Added ${name}.`;
  });
}
export async function editPlant(form: FormData) {
  await run(form, async (me) => {
    admin(me);
    const name = text(form, 'name', 60);
    if (name.length < 2) throw new Stop('Give the plant a name.');
    const db = sql();
    if ((await db`select 1 from hx_plants where lower(name) = ${name.toLowerCase()} and id <> ${text(form, 'id')}`).length) throw new Stop(`${name} is already on the list.`);
    const done = await db`update hx_plants set name = ${name}, location = ${text(form, 'location', 120)} where id = ${text(form, 'id')} returning id`;
    if (!done.length) throw new Stop('That plant no longer exists.');
    return `Saved ${name}.`;
  });
}
export async function deletePlant(form: FormData) {
  await run(form, async (me) => {
    admin(me);
    const db = sql();
    const id = text(form, 'id');
    if ((await db`select 1 from hx_tasks where plant_id = ${id} limit 1`).length) throw new Stop('Move or delete this plant’s tasks first.');
    await db`delete from hx_plants where id = ${id}`;
    return 'Plant deleted.';
  });
}
export async function addCat(form: FormData) {
  await run(form, async (me) => {
    admin(me);
    const name = text(form, 'name', 60);
    if (name.length < 2) throw new Stop('Give the category a name.');
    const db = sql();
    if ((await db`select 1 from hx_cats where lower(name) = ${name.toLowerCase()}`).length) throw new Stop(`${name} is already on the list.`);
    const sort = Number((await db`select coalesce(max(sort), 0) + 1 as n from hx_cats`)[0].n);
    await db`insert into hx_cats ${db({ id: newId(), name, sort, at: Date.now() })}`;
    return `Added ${name}.`;
  });
}
export async function editCat(form: FormData) {
  await run(form, async (me) => {
    admin(me);
    const name = text(form, 'name', 60);
    if (name.length < 2) throw new Stop('Give the category a name.');
    const db = sql();
    if ((await db`select 1 from hx_cats where lower(name) = ${name.toLowerCase()} and id <> ${text(form, 'id')}`).length) throw new Stop(`${name} is already on the list.`);
    await db`update hx_cats set name = ${name} where id = ${text(form, 'id')}`;
    return `Saved ${name}.`;
  });
}
export async function deleteCat(form: FormData) {
  await run(form, async (me) => {
    admin(me);
    const db = sql();
    const id = text(form, 'id');
    if ((await db`select 1 from hx_tasks where cat_id = ${id} limit 1`).length) throw new Stop('Move or delete this category’s tasks first.');
    await db`delete from hx_cats where id = ${id}`;
    return 'Category deleted.';
  });
}

// Tasks: anyone on the page can add and change them.
async function taskFields(form: FormData) {
  const snap = await snapshot();
  const plant = snap.plants.find((p) => p.id === text(form, 'plant'));
  const cat = snap.cats.find((c) => c.id === text(form, 'cat'));
  if (!plant) throw new Stop('Choose the plant.');
  if (!cat) throw new Stop('Choose the category.');
  const title = text(form, 'title', 200);
  if (title.length < 3) throw new Stop('Give the task a title.');
  const w = text(form, 'with');
  const owner = text(form, 'owner');
  const state = await getState();
  if (owner && !peopleOf(state).some((p) => p.id === owner && p.active)) throw new Stop('Choose who owns the task.');
  const status = (Object.keys(STATUS) as Status[]).includes(text(form, 'status') as Status) ? (text(form, 'status') as Status) : 'open';
  return {
    plant_id: plant.id, cat_id: cat.id, title, note: text(form, 'note'), next: text(form, 'next'), remarks: text(form, 'remarks'),
    with_side: (WITH as readonly string[]).includes(w) ? w : 'Both', owner_id: owner, due: day(form, 'due'), status,
  };
}
export async function addTask(form: FormData) {
  const me = await hxMe();
  let id = '';
  await run(form, async () => {
    const f = await taskFields(form);
    id = newId();
    const now = Date.now();
    const db = sql();
    await db`insert into hx_tasks ${db({ id, ...f, by_id: me.user.id, at: now, updated: now, done_at: f.status === 'done' ? now : 0, watchers: db.json([me.user.id]) })}`;
    // Milestones typed one per line: "Title" or "Title | 2027-01-15".
    const lines = text(form, 'milestones', 4000).split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 30);
    for (const [i, line] of lines.entries()) {
      const [title, date] = line.split('|').map((s) => s.trim());
      const due = /^\d{4}-\d{2}-\d{2}$/.test(date ?? '') ? date : '';
      await db`insert into hx_ms ${db({ id: newId(), task_id: id, title: title.slice(0, 200), due, sort: i })}`;
    }
    await log(id, me.user.id, 'created the task');
    const t = await task(id);
    if (t.ownerId && t.ownerId !== me.user.id) await tell(t, me, 'New task for you', `${me.user.name} added a task and made you its owner.`, t.note ? { label: 'Current status', text: t.note } : undefined);
    return 'Task added.';
  });
}
export async function editTask(form: FormData) {
  await run(form, async (me) => {
    const before = await task(text(form, 'id'));
    const f = await taskFields(form);
    const db = sql();
    const doneAt = f.status === 'done' ? before.doneAt || Date.now() : 0;
    await db`update hx_tasks set ${db({ ...f, updated: Date.now(), done_at: doneAt })} where id = ${before.id}`;
    const changes = [
      before.title !== f.title && `renamed it to "${f.title}"`,
      before.status !== f.status && `set it to ${STATUS[f.status]}`,
      before.due !== f.due && (f.due ? `moved the due date to ${pretty(f.due)}` : 'removed the due date'),
      before.ownerId !== f.owner_id && 'changed the owner',
      before.with !== f.with_side && `put it with ${f.with_side}`,
      before.note !== f.note && 'updated the current status',
      before.next !== f.next && 'updated the next step',
      (before.plantId !== f.plant_id || before.catId !== f.cat_id) && 'moved it to another plant or category',
      before.remarks !== f.remarks && 'updated the remarks',
    ].filter(Boolean) as string[];
    if (!changes.length) return 'Nothing changed.';
    const summary = changes.join(', ');
    await log(before.id, me.user.id, summary);
    const t = await task(before.id);
    await tell(t, me, 'Updated', `${me.user.name} ${summary}.`, before.note !== f.note && f.note ? { label: 'Current status', text: f.note } : undefined, [f.owner_id]);
    return 'Task saved.';
  });
}
export async function setStatus(form: FormData) {
  await run(form, async (me) => {
    const t = await task(text(form, 'id'));
    const s = text(form, 'status') as Status;
    if (!(s in STATUS)) throw new Stop('Choose a status.');
    if (s === t.status) return 'No change.';
    await sql()`update hx_tasks set status = ${s}, updated = ${Date.now()}, done_at = ${s === 'done' ? Date.now() : 0} where id = ${t.id}`;
    await log(t.id, me.user.id, `set it to ${STATUS[s]}`);
    await tell({ ...t, status: s }, me, s === 'done' ? 'Done' : 'Status changed', `${me.user.name} set this task to ${STATUS[s]}.`);
    return `Set to ${STATUS[s]}.`;
  });
}
export async function deleteTask(form: FormData) {
  await run(form, async (me) => {
    admin(me);
    const t = await task(text(form, 'id'));
    const ids = await audience(t);
    const db = sql();
    await db.begin(async (tx) => {
      await tx`delete from hx_ms where task_id = ${t.id}`;
      await tx`delete from hx_comments where task_id = ${t.id}`;
      await tx`delete from hx_files where task_id = ${t.id}`;
      await tx`delete from hx_tasks where id = ${t.id}`;
    });
    await log(t.id, me.user.id, `deleted the task "${t.title}"`);
    const people = peopleOf(await getState()).filter((p) => p.active);
    notify(ids.flatMap((id) => {
      const to = people.find((p) => p.id === id);
      return to ? [hxMail(to.user, me.user, `Deleted: ${t.title}`, `${me.user.name} deleted this task. Its milestones, comments and files are gone too.`, t.title, '', undefined)] : [];
    }));
    return 'Task deleted.';
  });
}
export async function follow(form: FormData) {
  await run(form, async (me) => {
    const t = await task(text(form, 'id'));
    const on = !t.watchers.includes(me.user.id);
    const next = on ? [...t.watchers, me.user.id] : t.watchers.filter((w) => w !== me.user.id);
    await sql()`update hx_tasks set watchers = ${sql().json(next)} where id = ${t.id}`;
    return on ? 'You will get emails about this task.' : 'You will no longer get emails about this task, unless you own it or comment on it.';
  });
}

// Milestones.
export async function addMilestone(form: FormData) {
  await run(form, async (me) => {
    const t = await task(text(form, 'id'));
    const title = text(form, 'title', 200);
    if (title.length < 2) throw new Stop('Name the milestone.');
    const due = day(form, 'due');
    const db = sql();
    const sort = t.ms.length ? Math.max(...t.ms.map((m) => m.sort)) + 1 : 0;
    await db`insert into hx_ms ${db({ id: newId(), task_id: t.id, title, due, sort })}`;
    await db`update hx_tasks set updated = ${Date.now()} where id = ${t.id}`;
    await log(t.id, me.user.id, `added the milestone "${title}"${due ? ` for ${pretty(due)}` : ''}`);
    await tell(t, me, 'New milestone', `${me.user.name} added the milestone "${title}"${due ? `, due ${pretty(due)}` : ''}.`);
    return 'Milestone added.';
  });
}
async function milestone(id: string) {
  const rows = await sql()`select * from hx_ms where id = ${id}`;
  if (!rows.length) throw new Stop('That milestone no longer exists.');
  return { row: rows[0], t: await task(String(rows[0].task_id)) };
}
export async function toggleMilestone(form: FormData) {
  await run(form, async (me) => {
    const { row, t } = await milestone(text(form, 'ms'));
    const done = !Number(row.done_at);
    const db = sql();
    await db`update hx_ms set done_at = ${done ? Date.now() : 0}, done_by = ${done ? me.user.id : ''} where id = ${row.id}`;
    await db`update hx_tasks set updated = ${Date.now()}, status = case when status = 'open' and ${done} then 'doing' else status end where id = ${t.id}`;
    await log(t.id, me.user.id, `${done ? 'reached' : 'reopened'} the milestone "${row.title}"`);
    await tell(t, me, done ? 'Milestone reached' : 'Milestone reopened', `${me.user.name} marked "${row.title}" as ${done ? 'done' : 'not done'}.`);
    return done ? 'Milestone reached.' : 'Milestone reopened.';
  });
}
export async function editMilestone(form: FormData) {
  await run(form, async (me) => {
    const { row, t } = await milestone(text(form, 'ms'));
    const title = text(form, 'title', 200);
    if (title.length < 2) throw new Stop('Name the milestone.');
    const due = day(form, 'due');
    await sql()`update hx_ms set title = ${title}, due = ${due} where id = ${row.id}`;
    if (row.due !== due || row.title !== title) {
      await log(t.id, me.user.id, `changed the milestone "${row.title}"${row.due !== due ? ` to ${due ? pretty(due) : 'no date'}` : ''}`);
      if (row.due !== due) await tell(t, me, 'Milestone date changed', `${me.user.name} moved "${title}" from ${row.due ? pretty(row.due) : 'no date'} to ${due ? pretty(due) : 'no date'}.`);
    }
    return 'Milestone saved.';
  });
}
export async function deleteMilestone(form: FormData) {
  await run(form, async (me) => {
    const { row, t } = await milestone(text(form, 'ms'));
    await sql()`delete from hx_ms where id = ${row.id}`;
    await log(t.id, me.user.id, `deleted the milestone "${row.title}"`);
    await tell(t, me, 'Milestone removed', `${me.user.name} deleted the milestone "${row.title}".`);
    return 'Milestone deleted.';
  });
}

// Comments.
export async function addComment(form: FormData) {
  await run(form, async (me) => {
    const t = await task(text(form, 'id'));
    const body = text(form, 'body', 4000);
    if (body.length < 2) throw new Stop('Write your comment first.');
    const db = sql();
    await db`insert into hx_comments ${db({ id: newId(), task_id: t.id, by_id: me.user.id, body, at: Date.now() })}`;
    await db`update hx_tasks set updated = ${Date.now()} where id = ${t.id}`;
    await log(t.id, me.user.id, 'commented');
    await tell(t, me, `${me.user.name} commented`, `${me.user.name} (${me.side}) commented on this task.`, { label: 'Comment', text: body });
    return 'Comment posted.';
  });
}
export async function deleteComment(form: FormData) {
  await run(form, async (me) => {
    const rows = await sql()`select * from hx_comments where id = ${text(form, 'comment')}`;
    if (!rows.length) throw new Stop('That comment no longer exists.');
    if (rows[0].by_id !== me.user.id && !me.admin) throw new Stop('Only the writer or an admin can delete a comment.');
    await sql()`delete from hx_comments where id = ${rows[0].id}`;
    await log(String(rows[0].task_id), me.user.id, 'deleted a comment');
    return 'Comment deleted.';
  });
}
export async function deleteFile(form: FormData) {
  await run(form, async (me) => {
    const rows = await sql()`select * from hx_files where id = ${text(form, 'file')}`;
    if (!rows.length) throw new Stop('That file no longer exists.');
    if (rows[0].by_id !== me.user.id && !me.admin) throw new Stop('Only the person who uploaded it or an admin can delete a file.');
    await sql()`delete from hx_files where id = ${rows[0].id}`;
    await log(String(rows[0].task_id), me.user.id, `deleted the file ${rows[0].name}`);
    return 'File deleted.';
  });
}

// People: admins add Haldiram's people and send them sign-in links. The super admin also chooses team admins of this page.
const WEEK = 7 * 864e5;
function guestMail(to: User, from: User, reset: boolean): Mail {
  return {
    to, from, must: true,
    subject: reset ? 'Your new sign-in link for the jouleWise × Haldiram task page' : `${from.name} added you to the jouleWise × Haldiram task page`,
    lead: reset ? `${from.name} created a new sign-in link for you.` : `${from.name} added you to the page where Haldiram and jouleWise track their energy projects by plant, milestone and date.`,
    title: 'Choose your password to sign in',
    facts: `The link works once, until ${shortDate(to.inviteExp)}. Your sign-in email is ${to.email}.`,
    link: `${site}/invite/${to.invite}`, button: 'Choose password and sign in',
    footer: 'You got this email because an admin of the jouleWise × Haldiram task page entered this address. If you did not expect it, you can ignore it.',
  };
}
export async function addGuest(form: FormData) {
  await run(form, async (me) => {
    admin(me);
    const name = text(form, 'name', 80);
    const email = text(form, 'email', 160).toLowerCase();
    if (name.length < 2) throw new Stop('Enter the person’s name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Stop('Enter a valid email address.');
    const role = text(form, 'role') === 'admin' ? 'admin' : 'member';
    const added = await change((state) => {
      if ([...state.users, ...state.guests, ...state.staff].some((u) => u.email === email)) throw new Stop('Someone with that email can already sign in.');
      const u: User = { id: randomBytes(6).toString('hex'), name, email, role: 'member', hx: role, active: true, pass: null, sv: 1, invite: newToken(), inviteExp: Date.now() + WEEK, fails: 0, lockUntil: 0, createdAt: Date.now() };
      state.guests.push(u);
      return u;
    });
    notify([guestMail(added, me.user, false)]);
    return `Added ${name}. Their sign-in link is on its way to ${email}.`;
  });
}
export async function changeGuest(form: FormData) {
  await run(form, async (me) => {
    admin(me);
    const op = text(form, 'op');
    const id = text(form, 'id');
    if (id === me.user.id && op !== 'link') throw new Stop('You cannot change your own access.');
    const u = await change((state) => {
      const g = state.guests.find((x) => x.id === id);
      if (!g) throw new Stop('That person no longer exists.');
      if (op === 'admin' || op === 'member') g.hx = op;
      else if (op === 'deactivate') Object.assign(g, { active: false, sv: g.sv + 1, invite: null });
      else if (op === 'activate') g.active = true;
      else if (op === 'link') {
        if (!g.active) throw new Stop('Reactivate this person first.');
        Object.assign(g, { invite: newToken(), inviteExp: Date.now() + WEEK });
      }
      return g;
    });
    if (op === 'link') notify([guestMail(u, me.user, !!u.pass)]);
    return { admin: `${u.name} is now an admin of this page.`, member: `${u.name} is now a member.`, deactivate: `${u.name} is deactivated and signed out.`, activate: `${u.name} is active again.`, link: `A new sign-in link is on its way to ${u.email}.` }[op] ?? 'Saved.';
  });
}
export async function setTeamRole(form: FormData) {
  await run(form, async (me) => {
    if (!me.superAdmin) throw new Stop('Only an admin of jouleWise Tasks can choose the team’s admins here.');
    const role = text(form, 'role') === 'admin' ? 'admin' : 'member';
    const u = await change((state) => {
      const x = state.users.find((y) => y.id === text(form, 'id'));
      if (!x) throw new Stop('That person no longer exists.');
      if (role === 'admin') x.hx = 'admin';
      else {
        // Stepping down as admin here keeps them on the page (they were let in before), so it goes on their access list.
        delete x.hx;
        if (x.role !== 'admin') x.pages = [...new Set([...(x.pages ?? []), 'haldiram'])];
      }
      return x;
    });
    return role === 'admin' ? `${u.name} can now manage plants, categories and people here.` : `${u.name} is now a member here.`;
  });
}

// Haldiram's people manage their own password and emails here; the team uses the Account page.
export async function guestPassword(form: FormData) {
  await run(form, async (me) => {
    if (!checkPassword(String(form.get('current') ?? ''), me.user.pass)) throw new Stop('Your current password is not right.');
    const password = String(form.get('password') ?? '');
    if (password.length < 6) throw new Stop('Use a password of at least 6 characters.');
    if (password !== String(form.get('confirm') ?? '')) throw new Stop('The two passwords do not match.');
    const pass = hashPassword(password);
    const u = await change((state) => {
      const x = state.guests.find((y) => y.id === me.user.id);
      if (!x) throw new Stop('Change your password on your Account page.');
      Object.assign(x, { pass, sv: x.sv + 1 });
      return x;
    });
    await startSession(u);
    return 'Password changed. Other devices are signed out.';
  });
}
export async function guestMail2(form: FormData) {
  await run(form, async (me) => {
    const on = text(form, 'mail') === 'on';
    await change((state) => {
      const x = state.guests.find((y) => y.id === me.user.id);
      if (!x) throw new Stop('Change your emails on your Account page.');
      x.mail = on ? undefined : false;
    });
    return on ? 'Emails are on.' : 'Emails are off.';
  });
}
