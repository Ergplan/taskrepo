// Logic checks on a local copy: the numbers the app shows agree with its lists, dates fall on the right side of
// "overdue", repeats, reopening, tags, deactivated people and the client rules behave as the app says they do.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Browser, check, done } from './lib.mjs';

const pw = () => randomBytes(12).toString('base64url');
const file = `${process.env.DATA_DIR}/state.json`;
const state = () => JSON.parse(readFileSync(file, 'utf8'));
const asha = new Browser(), ravi = new Browser(), tara = new Browser();
const ashaPw = pw();
await asha.submit('/setup', 'Create admin account', { code: process.env.SETUP_CODE, name: 'Asha Admin', email: 'asha@example.test', password: ashaPw, confirm: ashaPw });
const join = async (b, name, email) => {
  const r = await asha.submit('/team', 'Add person', { name, email, role: 'member' });
  const link = [...r.html.matchAll(/value="[^"]*(\/invite\/[A-Za-z0-9_-]+)"/g)].map((m) => m[1]).pop();
  const p = pw();
  if (b) await b.submit(link, 'Save password and sign in', { password: p, confirm: p });
};
await join(ravi, 'Ravi Member', 'ravi@example.test');
await join(tara, 'Tara Third', 'tara@example.test');
await join(null, 'Imran Fourth', 'imran@example.test');
let r = await asha.get('/');
const idOf = (name) => r.html.match(new RegExp(`<option value="([0-9a-f]{12})">${name}`))[1];
const ashaId = idOf('Asha Admin'), raviId = idOf('Ravi Member'), taraId = idOf('Tara Third'), imranId = idOf('Imran Fourth');
for (const name of ['Haldiram', 'BRPL', 'Lumax']) await asha.submit('/', 'Add client', { name, color: '0' });
const day = (n) => new Date(Date.now() + n * 864e5 + 5.5 * 36e5).toISOString().slice(0, 10);
const assign = (who, f) => who.submit('/', 'Assign task', { details: '', priority: 'normal', due: '', project: 'Haldiram', ...f });
const tid = (title) => state().tasks.find((t) => t.title === title).id;
const note = (res) => (res.html.match(/class="notice[^"]*"[^>]*>([^<]*)/) ?? ['', ''])[1];

await assign(asha, { title: 'Due yesterday', assigneeId: raviId, due: day(-1) });
await assign(asha, { title: 'Due today', assigneeId: raviId, due: day(0) });
await assign(asha, { title: 'Due tomorrow', assigneeId: taraId, due: day(1), project: 'BRPL' });
await assign(asha, { title: 'No date', assigneeId: ashaId, project: 'Lumax' });
await assign(ravi, { title: 'From Ravi to Asha', assigneeId: ashaId, due: day(-3), project: 'BRPL', tagIds: [taraId] });
await assign(ravi, { title: 'Ravi own', assigneeId: raviId, due: day(5), project: 'Lumax' });
await assign(asha, { title: 'To be closed late', assigneeId: taraId, due: day(-2) });
await assign(asha, { title: 'To be closed on time', assigneeId: taraId, due: day(2) });
await tara.submit(`/?task=${tid('To be closed late')}`, 'Close task', { update: 'Done, late.' });
await tara.submit(`/?task=${tid('To be closed on time')}`, 'Close task', { update: 'Done in time.' });

// 1. The menu's numbers are the lists' lengths, for an admin and for a member.
const cards = (html) => (html.match(/<li id="t-[0-9a-f]{12}"[^>]*class="task/g) ?? []).length;
const menu = (html) => Object.fromEntries([...html.matchAll(/href="(\/|\/\?view=(\w+))"[^>]*>([^<]+?) (?:<!-- -->)?<span>(\d+)<\/span>/g)].map((m) => [m[2] ?? 'open', Number(m[4])]));
for (const [who, name] of [[asha, 'admin'], [ravi, 'member'], [tara, 'tagged member']]) {
  const home = await who.get('/?layout=list');
  const m = menu(home.html);
  const got = {};
  for (const v of ['open', 'mine', 'given', 'tagged', 'late', 'closed']) got[v] = cards((await who.get(`/?view=${v}&layout=list`)).html);
  got.open = cards(home.html);
  check(`L01 ${name}: the six menu counts equal the number of tasks each view lists`, Object.keys(got).every((k) => m[k] === got[k]), JSON.stringify({ menu: m, lists: got }));
}
r = await asha.get('/?layout=list');
const m0 = menu(r.html);
check('L02 expected numbers: 6 open, 2 overdue, 2 closed', m0.open === 6 && m0.late === 2 && m0.closed === 2, JSON.stringify(m0));
const shelfHtml = r.html.match(/<nav class="shelf".*?<\/nav>/s)?.[0] ?? '';
const shelf = [...shelfHtml.matchAll(/<b>([^<]+)<\/b><small>(\d+) open(?:, (\d+) late)?<\/small>/g)].map((x) => ({ name: x[1], open: Number(x[2]), late: Number(x[3] ?? 0) }));
const all = shelf.find((s) => s.name === 'All folders'), rest = shelf.filter((s) => s.name !== 'All folders');
check('L03 the clients\' open and late counts add up to All folders, and to the menu', all && rest.reduce((n, s) => n + s.open, 0) === all.open && rest.reduce((n, s) => n + s.late, 0) === all.late && all.open === m0.open && all.late === m0.late, JSON.stringify(shelf));
for (const s of rest.filter((x) => x.open)) {
  const n = cards((await asha.get(`/?project=${encodeURIComponent(s.name)}&layout=list`)).html);
  check(`L04 ${s.name} shows ${s.open} open in the menu and lists ${n}`, n === s.open);
}

// 2. Overdue is strictly before today (India time).
r = await asha.get('/?view=late&layout=list');
check('L05 due yesterday is overdue; due today and no date are not', r.html.includes('>Due yesterday</a>') && !r.html.includes('>Due today</a>') && !r.html.includes('>No date</a>'));
r = await asha.get('/?view=closed&when=late');
const r2 = await asha.get('/?view=closed&when=ontime');
check('L06 a task closed after its due date counts as late, one closed before as on time', r.html.includes('To be closed late') && !r.html.includes('To be closed on time') && r2.html.includes('To be closed on time') && !r2.html.includes('To be closed late'));

// 3. Filters combine.
r = await asha.get(`/?person=${raviId}&layout=list`);
check('L07 a person filter lists only that person\'s open tasks', cards(r.html) === 3 && !r.html.includes('>Due tomorrow</a>'), String(cards(r.html)));
r = await asha.get(`/?project=BRPL&view=mine&layout=list`);
check('L08 a client and Mine together list only my tasks under that client', cards(r.html) === 1 && r.html.includes('From Ravi to Asha'), String(cards(r.html)));
r = await asha.get('/?q=yesterday&layout=list');
check('L09 search narrows to matching tasks', cards(r.html) === 1);

// 4. Repeats.
await assign(asha, { title: 'Monthly MIS', assigneeId: raviId, due: '2031-01-31', repeat: 'monthly' });
r = await ravi.submit(`/?task=${tid('Monthly MIS')}`, 'Close task', { update: 'Sent.' });
let series = state().tasks.filter((t) => t.title === 'Monthly MIS');
check('L10 closing a monthly task due 31 Jan opens the next one due 28 Feb', series.length === 2 && series.find((t) => t.status === 'open')?.due === '2031-02-28', series.map((t) => t.due).join());
const first = series.find((t) => t.status === 'closed').id;
await ravi.submit(`/?task=${first}`, 'Reopen', {});
await ravi.submit(`/?task=${first}`, 'Close task', { update: 'Sent again.' });
series = state().tasks.filter((t) => t.title === 'Monthly MIS');
check('L11 reopening it and closing it again does not open a second next task', series.length === 2, String(series.length));
await assign(asha, { title: 'Weekly call', assigneeId: raviId, due: '2031-03-03', repeat: 'weekly', tagIds: [taraId] });
await ravi.submit(`/?task=${tid('Weekly call')}`, 'Close task', { update: 'Held.' });
const wk = state().tasks.filter((t) => t.title === 'Weekly call').find((t) => t.status === 'open');
check('L12 a weekly task\'s next one is 7 days on, open, unrated, and keeps its tagged people', wk?.due === '2031-03-10' && !wk.rating && !wk.startedAt && wk.tagIds?.[0] === taraId, JSON.stringify(wk));

// 5. Closed tasks are frozen; reopening sets the rating aside.
const lateId = tid('To be closed late');
r = await asha.submit(`/?task=${lateId}`, 'Save rating', { stars: '4', note: 'Good' });
check('L13 the assigner rates a closed task', r.html.includes('Rating saved'));
r = await asha.submit(`/?task=${tid('Due today')}`, 'Save changes', { id: lateId, title: 'Changed after closing' });
check('L14 a closed task\'s details cannot be changed', note(r).includes('closed') && state().tasks.find((t) => t.id === lateId).title === 'To be closed late', note(r));
r = await asha.submit(`/?task=${tid('Due today')}`, 'Save tags', { id: lateId, tagIds: [imranId] });
check('L15 nor can people be tagged on it', note(r).includes('closed'), note(r));
await asha.submit(`/?task=${lateId}`, 'Reopen', {});
r = await asha.get(`/?task=${lateId}`);
check('L16 reopening sets its rating aside and keeps the earlier update', !r.html.includes('out of 5 stars') && r.html.includes('Earlier update'));

// 6. Who may do what.
r = await tara.submit(`/?task=${tid('Due tomorrow')}`, 'Close task', { id: tid('Ravi own'), update: 'Not mine to close.' });
check('L17 someone not on a task cannot close it', note(r).includes('Only the assignee'), note(r));
r = await tara.submit(`/?task=${tid('Due tomorrow')}`, 'Close task', { id: tid('From Ravi to Asha'), update: 'Tagged only.' });
check('L18 being tagged does not let you close it', note(r).includes('Only the assignee'), note(r));
r = await asha.submit('/', 'Assign task', { title: 'No client given', assigneeId: raviId, project: '' });
check('L19 a task cannot be assigned without a client', /client/i.test(note(r)) && !state().tasks.some((t) => t.title === 'No client given'), note(r));
r = await asha.submit('/', 'Assign task', { title: 'Self tag', assigneeId: raviId, project: 'Lumax', tagIds: [raviId, 'nope', taraId, taraId] });
const st = state().tasks.find((t) => t.title === 'Self tag');
check('L20 tags drop the assignee, unknown ids and repeats', JSON.stringify(st.tagIds) === JSON.stringify([taraId]), JSON.stringify(st.tagIds));

// 7. A tagged person's Activity.
await ravi.submit(`/?task=${tid('Self tag')}`, 'Post comment', { text: 'Started on it.' });
await ravi.submit(`/?task=${tid('Self tag')}`, 'Close task', { update: 'Finished.' });
r = await tara.get('/activity');
check('L21 a tagged person sees the comment and the closing in Activity', r.html.includes('commented on a task you are tagged on') && r.html.includes('closed a task you are tagged on'));

// 8. A deactivated person.
await assign(asha, { title: 'Waiting on Imran', assigneeId: imranId, project: 'BRPL' });
{
  const u = await asha.get('/team');
  const f = [...u.html.matchAll(/<form[^>]*>.*?<\/form>/gs)].map((x) => x[0]).find((x) => x.includes(`value="${imranId}"`) && x.includes('value="deactivate"'));
  const body = new FormData();
  for (const m of f.matchAll(/<input type="hidden" name="([^"]*)"(?: value="([^"]*)")?/g)) body.append(m[1], m[2] ?? '');
  await asha.request('/team', { method: 'POST', body });
}
let s = state();
check('L22a the admin deactivates a person', s.users.find((u) => u.id === imranId).active === false);
r = await asha.get('/clients');
check('L22b the data check points out the open task still waiting on them', /1 open task\(s\) are for Imran Fourth, who is deactivated/.test(r.html));
await asha.submit(`/?task=${tid('Waiting on Imran')}`, 'Save changes', { assigneeId: taraId });
await assign(asha, { title: 'For someone leaving', assigneeId: taraId, project: 'BRPL' });
r = await asha.get('/');
const newForm = [...r.html.matchAll(/<form[^>]*>.*?<\/form>/gs)].map((x) => x[0]).find((x) => x.includes('Assign task')) ?? '';
check('L22 a deactivated person is not offered for new tasks or tags', newForm.includes(`value="${taraId}"`) && !newForm.includes(`value="${imranId}"`));
r = await asha.submit('/', 'Assign task', { title: 'To the deactivated', assigneeId: imranId, project: 'BRPL' });
check('L23 and a forged assignment to them is refused', note(r).includes('Choose who the task is for'), note(r));

// 9. Clients.
r = await asha.submit('/?project=Lumax', 'Delete client', { name: 'Lumax', fate: 'move', moveto: 'BRPL', sure: 'on' });
s = state();
check('L24 deleting a client with "move" puts every one of its tasks under the other client', !s.tasks.some((t) => t.project === 'Lumax') && !s.folders.some((f) => f.name === 'Lumax') && s.tasks.filter((t) => ['No date', 'Ravi own', 'Self tag'].includes(t.title)).every((t) => t.project === 'BRPL'));
r = await asha.submit('/?project=BRPL', 'Save client', { rename: 'BRPL Delhi' });
s = state();
check('L25 renaming a client renames it on all its tasks', !s.tasks.some((t) => t.project === 'BRPL') && s.tasks.filter((t) => t.project === 'BRPL Delhi').length >= 5, note(r));
const every = state().tasks;
check('L26 at the end every task has a client that exists, and no task is stored twice', every.every((t) => t.project && state().folders.some((f) => f.name === t.project)) && new Set(every.map((t) => t.id)).size === every.length, every.filter((t) => !state().folders.some((f) => f.name === t.project)).map((t) => `${t.title}:${t.project}`).join());
r = await asha.get('/clients');
check('L27 the data check has nothing to report on this data', !r.html.includes('datacheck'), (r.html.match(/<section class="glass datacheck">.*?<\/section>/s) ?? [''])[0].slice(0, 300));
done();
