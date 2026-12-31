'use server';
import { randomBytes } from 'node:crypto';
import { redirect } from 'next/navigation';
import { anyUser, newToken } from '../../lib/auth';
import { change, getState, shortDate, type State, type User } from '../../lib/data';
import { type Mail, mailOn, notify } from '../../lib/mail';
import * as ps from '../../lib/sites';
import { siteMail, taskFacts, taskPath } from '../../lib/site-mail';
import { DriveError } from '../../lib/drive';
import * as pf from '../../lib/site-files';
import * as pt from '../../lib/site-tables';
import * as sd from '../../lib/site-studio';
import * as fee from '../../lib/site-fees';
import { AiDown, suggest } from '../../lib/site-ai';

class Stop extends Error {}
const WEEK = 7 * 864e5;
const home = (process.env.APP_URL ?? 'https://tasks.joulewise.tech').replace(/\/$/, '');
const text = (form: FormData, key: string) => String(form.get(key) ?? '').trim();
const fields = (form: FormData) => Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === 'string')) as Record<string, string>;
// A task says where it belongs in one field: "s:<work stream>" or "a:<activity>".
function placed(form: FormData) {
  const raw = fields(form);
  const [kind, id] = (raw.where ?? '').split(':');
  return { ...raw, streamId: kind === 's' ? id : '', actId: kind === 'a' ? id : '' };
}

function go(back: string, key: 'error' | 'done', message: string): never {
  const url = new URL(back, 'http://local');
  url.searchParams.delete('error');
  url.searchParams.delete('done');
  url.searchParams.set(key, message);
  redirect(url.pathname + url.search);
}
// Where the form came from: only ever a page under /projects.
function backOf(form: FormData) {
  const back = text(form, 'back');
  return back.startsWith('/projects') && !back.includes('//') ? back : '/projects';
}
// Anyone signed in may ask; lib/sites.ts decides, change by change, whether this person has a seat on that project.
async function who(): Promise<{ me: User; state: State }> {
  const me = await anyUser();
  if (!me) redirect('/login');
  return { me, state: await getState() };
}
async function run(form: FormData, work: (me: User, state: State, siteId: string) => Promise<string>) {
  const { me, state } = await who();
  const back = backOf(form);
  let said = '';
  try {
    said = await work(me, state, text(form, 'site'));
  } catch (e) {
    if (e instanceof Stop || e instanceof ps.Refused || e instanceof DriveError || e instanceof AiDown) go(back, 'error', e.message);
    console.error('projects:', e);
    go(back, 'error', 'That did not save. Try again in a moment.');
  }
  go(back, 'done', said);
}

// Emails about a project go only to people who can open it (built in lib/site-mail.ts, shared with the Claude connector).
const mail = siteMail;
const everyone = (state: State) => [...state.users, ...state.staff];

export async function newProject(form: FormData) {
  const { me, state } = await who();
  let slug = '';
  try {
    const site = await ps.createSite(me, state, fields(form));
    slug = site.slug;
    notify(mail(state.users.find((u) => u.id === site.leadId), me, site, `You lead the ${site.name} project`, `${me.name} opened the project ${site.name} and made you its lead. Set up its work streams, activities and key dates.`, site.name));
  } catch (e) {
    if (e instanceof ps.Refused) go('/projects?new=1', 'error', e.message);
    throw e;
  }
  redirect(`/projects/${slug}?tab=plan&done=${encodeURIComponent('Project opened. Add its work streams and activities.')}`);
}
export const saveDetails = async (form: FormData) => run(form, async (me, state, id) => {
  await ps.saveSite(id, me, state, fields(form));
  return 'Project details saved.';
});
export const setLead = async (form: FormData) => run(form, async (me, state, id) => {
  const { out, site } = await ps.setLead(id, me, state, text(form, 'userId'));
  notify(mail(out, me, site, `You lead the ${site.name} project`, `${me.name} made you the lead of ${site.name}. You set its plan, key dates and team.`, site.name));
  return `${out.name} now leads this project.`;
});
export const addMember = async (form: FormData) => run(form, async (me, state, id) => {
  const { out, site } = await ps.addMember(id, me, state, text(form, 'userId'));
  notify(mail(out, me, site, `You are on the ${site.name} project`, `${me.name} added you to the project ${site.name}. It is now in your left menu under Projects.`, site.name));
  return `Added ${out.name} to the project.`;
});
export const removeMember = async (form: FormData) => run(form, async (me, state, id) => {
  await ps.removeMember(id, me, state, text(form, 'userId'));
  return 'Removed from the project.';
});

// The client's own people: an admin adds them; each gets a link to choose a password and then sees this one project.
const inviteMail = (to: User, from: User, site: ps.Site): Mail => ({
  to, from, must: true, subject: `Your sign-in for the ${site.name} project page`,
  lead: `${from.name} of jouleWise added you to the ${site.name} project page, where you can follow the plan, key dates and tasks. Choose your password to sign in.`,
  title: `${site.name} project page`, facts: `The link works once, until ${shortDate(to.inviteExp)}. Your sign-in email is ${to.email}.`,
  link: `${home}/invite/${to.invite}`, button: 'Choose password and sign in',
  footer: 'You got this email because an admin of jouleWise Tasks entered this address. If you did not expect it, you can ignore it.',
});
export const addStaff = async (form: FormData) => run(form, async (me, state, id) => {
  const site = (await ps.allSites(state)).find((s) => s.id === id);
  if (!site || ps.seatOf(site, me, state) !== 'admin') throw new Stop('Only an admin can add the client’s people.');
  const name = text(form, 'name').slice(0, 80);
  const email = text(form, 'email').toLowerCase().slice(0, 160);
  if (name.length < 2) throw new Stop('Enter the person’s name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Stop('Enter a valid email address.');
  const added = await change((s) => {
    if ([...s.users, ...s.guests, ...s.staff].some((u) => u.email === email)) throw new Stop('Someone with that email can already sign in.');
    if (s.staff.filter((u) => u.site === id).length >= 50) throw new Stop('A project can have up to 50 client people.');
    const u: User = { id: randomBytes(6).toString('hex'), name, email, role: 'member', site: id, active: true, pass: null, sv: 1, invite: newToken(), inviteExp: Date.now() + WEEK, fails: 0, lockUntil: 0, createdAt: Date.now() };
    s.staff.push(u);
    return u;
  });
  notify([inviteMail(added, me, site)]);
  return `Added ${name}. ${mailOn ? `Their sign-in link is on its way to ${email}.` : 'Email is off here, so send them the link from this page.'}`;
});
export const changeStaff = async (form: FormData) => run(form, async (me, state, id) => {
  const site = (await ps.allSites(state)).find((s) => s.id === id);
  if (!site || ps.seatOf(site, me, state) !== 'admin') throw new Stop('Only an admin can change the client’s people.');
  const op = text(form, 'op');
  const u = await change((s) => {
    const x = s.staff.find((y) => y.id === text(form, 'userId') && y.site === id);
    if (!x) throw new Stop('That person no longer exists.');
    if (op === 'off') Object.assign(x, { active: false, sv: x.sv + 1, invite: null }); // signs them out everywhere
    else if (op === 'on') x.active = true;
    else if (op === 'link') {
      if (!x.active) throw new Stop('Let them back in first.');
      Object.assign(x, { invite: newToken(), inviteExp: Date.now() + WEEK });
    } else throw new Stop('That is not something this page can do.');
    return x;
  });
  if (op === 'link') notify([inviteMail(u, me, site)]);
  return op === 'off' ? `${u.name} can no longer sign in.` : op === 'on' ? `${u.name} can sign in again.` : `A new sign-in link is on its way to ${u.email}.`;
});

// The plan
export const saveStream = async (form: FormData) => run(form, async (me, state, id) => {
  const { out } = await ps.saveStream(id, me, state, fields(form));
  return `Work stream ${out.no}, ${out.title}, saved.`;
});
export const removeStream = async (form: FormData) => run(form, async (me, state, id) => {
  await ps.removeStream(id, me, state, text(form, 'id'));
  return 'Work stream removed.';
});
export const saveAct = async (form: FormData) => run(form, async (me, state, id) => {
  const before = (await ps.allSites(state)).find((s) => s.id === id)?.acts.find((a) => a.id === text(form, 'id'))?.ownerId ?? '';
  const { out, site } = await ps.saveAct(id, me, state, fields(form));
  if (out.ownerId && out.ownerId !== before) notify(mail(state.users.find((u) => u.id === out.ownerId), me, site, `${site.name}: you own ${out.title}`, `${me.name} made you the owner of an activity on ${site.name}${out.start ? `, planned from ${ps.longDate(out.start)} to ${ps.longDate(out.end)}` : ''}.`, out.title, { path: '?tab=plan' }));
  return 'Activity saved.';
});
export const removeAct = async (form: FormData) => run(form, async (me, state, id) => {
  await ps.removeAct(id, me, state, text(form, 'id'));
  return 'Activity removed. Its tasks stay under the work stream.';
});
export const saveDate = async (form: FormData) => run(form, async (me, state, id) => {
  await ps.saveDate(id, me, state, fields(form));
  return 'Key date saved.';
});
export const markDate = async (form: FormData) => run(form, async (me, state, id) => {
  await ps.markDate(id, me, state, text(form, 'id'), text(form, 'done') === '1');
  return text(form, 'done') === '1' ? 'Key date marked as met.' : 'Key date reopened.';
});
export const removeDate = async (form: FormData) => run(form, async (me, state, id) => {
  await ps.removeDate(id, me, state, text(form, 'id'));
  return 'Key date removed.';
});

// Tasks
const facts = taskFacts;
export const addTask = async (form: FormData) => run(form, async (me, state, id) => {
  const { out: t, site } = await ps.addTask(id, me, state, placed(form));
  const to = state.users.find((u) => u.id === t.assigneeId);
  notify(mail(to, me, site, `${me.name} gave you a task on ${site.name}: ${t.title}`, `${me.name} gave you a task on the ${site.name} project.`, t.title, { path: taskPath(t), facts: facts(site, t), note: t.details ? { label: 'Details', text: t.details } : undefined, button: 'Open the task' }));
  return `Task added for ${to?.name ?? 'them'}.`;
});
export const saveTask = async (form: FormData) => run(form, async (me, state, id) => {
  const { out, site } = await ps.saveTask(id, me, state, placed(form));
  const t = out.task;
  if (out.moved) notify(mail(state.users.find((u) => u.id === t.assigneeId), me, site, `${me.name} gave you a task on ${site.name}: ${t.title}`, `${me.name} gave you a task on the ${site.name} project.`, t.title, { path: taskPath(t), facts: facts(site, t), button: 'Open the task' }));
  return 'Task updated.';
});
export const closeTask = async (form: FormData) => run(form, async (me, state, id) => {
  const { out: t, site } = await ps.closeTask(id, me, state, text(form, 'id'), String(form.get('update') ?? ''));
  const tell = [...new Set([t.createdById, site.leadId, t.assigneeId])].filter((x) => x && x !== me.id);
  notify(tell.flatMap((x) => mail(state.users.find((u) => u.id === x), me, site, `${me.name} closed a task on ${site.name}: ${t.title}`, `${me.name} closed this task on the ${site.name} project.`, t.title, { path: taskPath(t), note: { label: 'Update', text: t.update }, button: 'Open the task' })));
  return 'Task closed.';
});
export const reopenTask = async (form: FormData) => run(form, async (me, state, id) => {
  const { out: t, site } = await ps.reopenTask(id, me, state, text(form, 'id'));
  if (t.assigneeId !== me.id) notify(mail(state.users.find((u) => u.id === t.assigneeId), me, site, `${me.name} reopened a task on ${site.name}: ${t.title}`, `${me.name} reopened this task on the ${site.name} project.`, t.title, { path: taskPath(t), button: 'Open the task' }));
  return 'Task reopened.';
});
export const commentTask = async (form: FormData) => run(form, async (me, state, id) => {
  const { out, site } = await ps.commentTask(id, me, state, text(form, 'id'), String(form.get('text') ?? ''));
  const t = out.task;
  // The person doing it, the person who gave it, the lead and everyone who has commented, as long as they can still open the project.
  const tell = [...new Set([t.assigneeId, t.createdById, site.leadId, ...t.comments.map((c) => c.byId)])].filter((x) => x && x !== me.id);
  const people = everyone(state).filter((u) => tell.includes(u.id) && ps.seatOf(site, u, state) !== 'none');
  notify(people.flatMap((u) => mail(u, me, site, `${me.name} commented on ${site.name}: ${t.title}`, `${me.name} commented on a task on the ${site.name} project.`, t.title, { path: taskPath(t), note: { label: 'Comment', text: out.comment.text }, button: 'Open the task' })));
  return 'Comment added.';
});
export const removeTask = async (form: FormData) => run(form, async (me, state, id) => {
  await ps.removeTask(id, me, state, text(form, 'id'));
  return 'Task deleted.';
});

// Files (uploads go through /api/projects/files; these are the buttons beside a file)
export const removeFile = async (form: FormData) => run(form, async (me, state, id) => {
  const f = await pf.removeFile(id, me, state, text(form, 'id'));
  return `${f.name} removed. It stays in the shared drive's bin for 30 days.`;
});
export const shareFile = async (form: FormData) => run(form, async (me, state, id) => {
  const on = text(form, 'shared') === '1';
  const { out } = await pf.shareFile(id, me, state, text(form, 'id'), on);
  return on ? `${out.name} is now shared with the client.` : `${out.name} is no longer shared with the client.`;
});
export const checkDrive = async (form: FormData) => run(form, async (me, state, id) => {
  const site = (await ps.allSites(state)).find((s) => s.id === id);
  if (!site || ps.seatOf(site, me, state) !== 'admin') throw new Stop('Only an admin can check the connection.');
  const s = await pf.driveStatus();
  if (!s.ok) throw new Stop(s.text);
  return s.text;
});

// Tables
export const addTable = async (form: FormData) => run(form, async (me, state, id) => {
  const { out } = await pt.addTable(id, me, state, fields(form));
  return `Table ${out.title} added.`;
});
export const shareTable = async (form: FormData) => run(form, async (me, state, id) => {
  const on = text(form, 'shared') === '1';
  const { out } = await pt.shareTable(id, me, state, text(form, 'id'), on);
  return on ? `${out.title} is now shared with the client.` : `${out.title} is no longer shared with the client.`;
});
export const removeTable = async (form: FormData) => run(form, async (me, state, id) => {
  await pt.removeTable(id, me, state, text(form, 'id'));
  return 'Table removed.';
});
export const saveRow = async (form: FormData) => run(form, async (me, state, id) => {
  await pt.saveRow(id, me, state, text(form, 'table'), text(form, 'row'), fields(form));
  return text(form, 'row') ? 'Row saved.' : 'Row added.';
});
export const removeRow = async (form: FormData) => run(form, async (me, state, id) => {
  await pt.removeRow(id, me, state, text(form, 'table'), text(form, 'row'));
  return 'Row removed.';
});

// The design studio
const usedGear = async (state: State, id: string) => (await ps.allSites(state)).some((s) => (s.designs ?? []).some((d) => [d.moduleId, d.inverterId, d.bessId].includes(id)));
export async function addDesign(form: FormData) {
  const { me, state } = await who();
  const back = backOf(form);
  let to = '';
  try {
    const { out, site } = await sd.addDesign(text(form, 'site'), me, state, fields(form), await sd.gearList());
    to = `/projects/${site.slug}?tab=design&d=${out.id}&part=land&done=${encodeURIComponent('Design started. Give its land first.')}`;
  } catch (e) {
    if (e instanceof ps.Refused) go(back, 'error', e.message);
    throw e;
  }
  redirect(to);
}
export const saveDesign = async (form: FormData) => run(form, async (me, state, id) => {
  const raw = fields(form);
  for (const k of ['site', 'back', 'id']) delete raw[k];
  await sd.saveDesign(id, me, state, text(form, 'id'), raw, await sd.gearList());
  return 'Design updated.';
});
export const landRect = async (form: FormData) => run(form, async (me, state, id) => {
  const l = Number(text(form, 'length')), w = Number(text(form, 'width'));
  if (!(l >= 5 && l <= 20000 && w >= 5 && w <= 20000)) throw new Stop('Give the length and width in metres, each from 5 to 20,000.');
  await sd.setLand(id, me, state, text(form, 'id'), { source: 'rect', points: [[0, 0], [l, 0], [l, w], [0, w]] });
  return 'Land set from its length and width.';
});
export const shareDesign = async (form: FormData) => run(form, async (me, state, id) => {
  const on = text(form, 'shared') === '1';
  const { out } = await sd.shareDesign(id, me, state, text(form, 'id'), on);
  return on ? `${out.name} is now shared with the client.` : `${out.name} is no longer shared with the client.`;
});
export async function removeDesign(form: FormData) {
  const { me, state } = await who();
  const back = backOf(form);
  let slug = '';
  try {
    slug = (await sd.removeDesign(text(form, 'site'), me, state, text(form, 'id'))).site.slug;
  } catch (e) {
    if (e instanceof ps.Refused) go(back, 'error', e.message);
    throw e;
  }
  redirect(`/projects/${slug}?tab=design&done=${encodeURIComponent('Design removed.')}`);
}
export const saveGear = async (form: FormData) => run(form, async (me, state) => {
  const g = await sd.saveGear(me, state, fields(form));
  return `${g.make} ${g.model} saved.`;
});
export const removeGear = async (form: FormData) => run(form, async (me, state) => {
  await sd.removeGear(me, state, text(form, 'id'), await usedGear(state, text(form, 'id')));
  return 'Entry removed from the equipment list.';
});

export const setBaseline = async (form: FormData) => run(form, async (me, state, id) => {
  const { out } = await ps.setBaseline(id, me, state);
  return `Baseline set from the dates of ${out} ${out === 1 ? 'activity' : 'activities'}. Changes from now show as slippage.`;
});

// Fees: admins only (lib/site-fees.ts checks the seat on every change)
export const saveFeeTerms = async (form: FormData) => run(form, async (me, state, id) => {
  await fee.saveTerms(id, me, state, fields(form));
  return 'Fee terms saved.';
});
export const saveInvoice = async (form: FormData) => run(form, async (me, state, id) => {
  const { out } = await fee.saveInvoice(id, me, state, fields(form));
  return `Invoice ${out} saved.`;
});
export const recordPayment = async (form: FormData) => run(form, async (me, state, id) => {
  const { out } = await fee.recordPayment(id, me, state, fields(form));
  return fee.owed(out) > 0 ? `Payment recorded. ${fee.rupees(fee.owed(out))} is still due on invoice ${out.no}.` : `Invoice ${out.no} is paid in full.`;
});
export const removeInvoice = async (form: FormData) => run(form, async (me, state, id) => {
  await fee.removeInvoice(id, me, state, text(form, 'id'));
  return 'Invoice removed.';
});

// ---- Team boards: master tasks, their sub-tasks, the thread under each master task, and Claude when asked.
const boardPath = (site: ps.Site, t: ps.STask) => `?task=${t.parentId || t.id}${t.parentId ? `#t-${t.id}` : ''}`;
const dueFact = (t: ps.STask) => [t.due ? `Due ${ps.longDate(t.due)}` : '', t.priority === 'high' ? 'High priority' : ''].filter(Boolean).join(', ');
// Everyone with a hand in a master task: who started it, who has a sub-task under it, and who has written in its thread.
const circle = (site: ps.Site, master: ps.STask) => [...new Set([master.createdById, ...ps.subsOf(site, master.id).flatMap((x) => [x.assigneeId, x.createdById]), ...master.comments.map((n) => n.byId)])];
const stillOn = (site: ps.Site, state: State, ids: string[], me: User) => state.users.filter((u) => ids.includes(u.id) && u.id !== me.id && ps.seatOf(site, u, state) !== 'none');

export const addMaster = async (form: FormData) => {
  const { me, state } = await who();
  const back = backOf(form);
  let t: ps.STask, site: ps.Site;
  try {
    ({ out: t, site } = await ps.addMaster(text(form, 'site'), me, state, { title: text(form, 'title'), details: String(form.get('details') ?? ''), due: text(form, 'due'), priority: text(form, 'priority') }));
  } catch (e) {
    if (e instanceof ps.Refused) go(back, 'error', e.message);
    console.error('projects:', e);
    go(back, 'error', 'That did not save. Try again in a moment.');
  }
  redirect(`/projects/${site.slug}?task=${t.id}&done=${encodeURIComponent('Master task started. Add its sub-tasks below.')}`);
};
export const addSub = async (form: FormData) => run(form, async (me, state, id) => {
  const { out, site } = await ps.addSub(id, me, state, { masterId: text(form, 'master'), title: text(form, 'title'), details: String(form.get('details') ?? ''), assigneeId: text(form, 'assigneeId'), due: text(form, 'due'), priority: text(form, 'priority'), noteId: text(form, 'note'), ideaId: text(form, 'idea') });
  const t = out.task, to = state.users.find((u) => u.id === t.assigneeId);
  if (to && to.id !== me.id) notify(mail(to, me, site, `${me.name} gave you a sub-task on ${site.name}: ${t.title}`, `${me.name} gave you a sub-task under “${out.master.title}” on the ${site.name} project.`, t.title, { path: boardPath(site, t), facts: dueFact(t), note: t.details ? { label: 'Details', text: t.details } : undefined, button: 'Open the task' }));
  return to?.id === me.id ? 'Sub-task added for you.' : `Sub-task added for ${to?.name ?? 'them'}.`;
});
export const saveBoardTask = async (form: FormData) => run(form, async (me, state, id) => {
  const { out, site } = await ps.saveBoardTask(id, me, state, { id: text(form, 'id'), title: text(form, 'title'), details: String(form.get('details') ?? ''), assigneeId: text(form, 'assigneeId'), due: text(form, 'due'), priority: text(form, 'priority') });
  const t = out.task, to = state.users.find((u) => u.id === t.assigneeId);
  if (out.moved && to && to.id !== me.id) notify(mail(to, me, site, `${me.name} gave you a sub-task on ${site.name}: ${t.title}`, `${me.name} gave you a sub-task on the ${site.name} project.`, t.title, { path: boardPath(site, t), facts: dueFact(t), button: 'Open the task' }));
  return t.parentId ? 'Sub-task updated.' : 'Master task updated.';
});
export const closeBoardTask = async (form: FormData) => run(form, async (me, state, id) => {
  const { out: t, site } = await ps.closeTask(id, me, state, text(form, 'id'), String(form.get('update') ?? ''));
  const master = t.parentId ? ps.taskOf(site, t.parentId) : t;
  const tell = t.parentId ? [t.createdById, t.assigneeId, master.createdById] : circle(site, master);
  notify(stillOn(site, state, tell, me).flatMap((u) => mail(u, me, site, `${me.name} closed ${t.parentId ? 'a sub-task' : 'a master task'} on ${site.name}: ${t.title}`, `${me.name} closed this ${t.parentId ? `sub-task under “${master.title}”` : 'master task'} on the ${site.name} project.`, t.title, { path: boardPath(site, t), note: { label: 'Update', text: t.update }, button: 'Open the task' })));
  const left = t.parentId ? ps.subsOf(site, master.id).filter((x) => x.status === 'open').length : 0;
  return t.parentId ? (left ? `Sub-task closed. ${left} still open under this master task.` : 'Sub-task closed. Every sub-task is done, so the master task can be closed.') : 'Master task closed.';
});
export const reopenBoardTask = async (form: FormData) => run(form, async (me, state, id) => {
  const { out: t, site } = await ps.reopenTask(id, me, state, text(form, 'id'));
  notify(stillOn(site, state, [t.assigneeId, t.createdById], me).flatMap((u) => mail(u, me, site, `${me.name} reopened a task on ${site.name}: ${t.title}`, `${me.name} reopened this on the ${site.name} project.`, t.title, { path: boardPath(site, t), button: 'Open the task' })));
  return t.parentId ? 'Sub-task reopened.' : 'Master task reopened.';
});
export const removeBoardTask = async (form: FormData) => run(form, async (me, state, id) => {
  const { out: t } = await ps.removeBoardTask(id, me, state, text(form, 'id'));
  return t.parentId ? 'Sub-task deleted.' : 'Master task deleted.';
});
export const postInThread = async (form: FormData) => run(form, async (me, state, id) => {
  const { out, site } = await ps.commentTask(id, me, state, text(form, 'id'), String(form.get('text') ?? ''));
  const t = out.task;
  notify(stillOn(site, state, circle(site, t), me).flatMap((u) => mail(u, me, site, `${me.name} wrote on ${site.name}: ${t.title}`, `${me.name} wrote in the thread of this master task on the ${site.name} project.`, t.title, { path: boardPath(site, t), note: { label: 'Message', text: out.comment.text }, button: 'Open the thread' })));
  return 'Posted.';
});
// Claude is asked in by a person, for one master task. Its answer goes into the thread; nothing else is changed.
export const askClaude = async (form: FormData) => run(form, async (me, state, id) => {
  const found = (await ps.allSites(state)).find((x) => x.id === id);
  const seat = found ? ps.seatOf(found, me, state) : 'none';
  if (!found || !ps.works(seat)) throw new ps.Refused('Only the project team can do that.');
  if (!ps.isOpen(found)) throw new ps.Refused('Claude answers in the threads of team boards only.');
  const master = ps.taskOf(found, text(form, 'id'));
  if (master.parentId) throw new ps.Refused('Ask Claude from the master task.');
  if (master.comments.filter((n) => n.ai).length >= ps.AI_PER_THREAD) throw new ps.Refused(`Claude has already answered ${ps.AI_PER_THREAD} times in this thread. Start a new master task for a new question.`);
  const answer = await suggest(found, master, state.users, me, String(form.get('question') ?? '').slice(0, 1000));
  await ps.addAiNote(id, me, state, master.id, answer.text, answer.ideas);
  return answer.ideas.length ? `Claude answered with ${answer.ideas.length} ${answer.ideas.length === 1 ? 'idea' : 'ideas'} for sub-tasks.` : 'Claude answered in the thread.';
});
