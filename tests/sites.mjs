// Project sites, on a local copy with a stand-in mail service (no real email leaves this machine).
// Start the app with RESEND_API_KEY=<made-up test value> MAIL_API_URL=http://127.0.0.1:3222/emails APP_URL=<BASE>.
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { Browser, check, done } from './lib.mjs';

const pw = () => randomBytes(12).toString('base64url');
const box = [];
const server = createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => { box.push(JSON.parse(raw)); res.writeHead(200, { 'content-type': 'application/json' }).end('{"id":"t"}'); });
});
await new Promise((r) => server.listen(3222, '127.0.0.1', r));
async function mails(n) {
  for (let i = 0; i < 40 && box.length < n; i++) await new Promise((r) => setTimeout(r, 100));
  await new Promise((r) => setTimeout(r, 600));
  return box.splice(0);
}
const to = (list) => list.map((m) => `${m.to[0].split('@')[0]}:${m.subject}`).sort().join(' | ');
const day = (n) => new Date(Date.now() + 5.5 * 36e5 + n * 864e5).toISOString().slice(0, 10);
const text = (html) => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

const asha = new Browser(), ajeet = new Browser(), ravi = new Browser(), tara = new Browser(), alok = new Browser(), hal = new Browser(), nobody = new Browser();
const ashaPw = pw();
await asha.submit('/setup', 'Create admin account', { code: process.env.SETUP_CODE, name: 'Asha Admin', email: 'asha@example.test', password: ashaPw, confirm: ashaPw });
const join = async (b, name, email) => {
  await asha.submit('/team', 'Add person', { name, email, role: 'member' });
  const m = (await mails(1))[0];
  const link = new URL(m.text.match(/https?:\/\/\S+\/invite\/[A-Za-z0-9_-]+/)[0]).pathname;
  const p = pw();
  await b.submit(link, 'Save password and sign in', { password: p, confirm: p });
};
await join(ajeet, 'Ajeet Singh', 'ajeet@example.test');
await join(ravi, 'Ravi Member', 'ravi@example.test');
await join(tara, 'Tara Outside', 'tara@example.test');
let r = await asha.get('/');
const idOf = (name) => r.html.match(new RegExp(`<option value="([0-9a-f]{12})">${name}`))[1];
const ajeetId = idOf('Ajeet Singh'), raviId = idOf('Ravi Member'), taraId = idOf('Tara Outside');

// ---- the two starting projects
r = await asha.get('/projects');
check('S01 the Projects page starts with Satya Renewables and Stellar Campa', r.status === 200 && r.html.includes('Satya Renewables') && r.html.includes('Stellar Campa') && r.html.includes('New project'));
const P = '/projects/satya-renewables';
r = await asha.get(P);
const t0 = text(r.html);
check('S02 Satya opens with Ajeet as lead, from 28 Dec 2026 for 12 months', t0.includes('Lead: Ajeet Singh') && t0.includes('28 Dec 2026 to 27 Dec 2027') && t0.includes('Jhansi, Uttar Pradesh'), t0.slice(0, 400));
check('S03 its five work streams from the proposal are side tabs', ['Procurement, design vetting and PMC', 'Debt syndication', 'C&I proposals for solar and BESS', 'BESS selection', 'Sale of power'].every((s) => t0.includes(s)) && (r.html.match(/href="\/projects\/satya-renewables\?tab=s-[0-9a-f]{12}"/g) ?? []).length >= 5);
check('S04 the overview says the 15 activities have no dates yet', t0.includes('15 activities have no dates yet') && t0.includes('0 of 15'), t0.match(/\d+ activit[^.]*no dates/)?.[0]);
r = await asha.get('/projects/stellar-campa');
const tS = text(r.html);
check('S05 Stellar Campa has its six work streams from the agreement and no lead yet', ['Metering and SLDC compliance', 'ergOS deployment and monitoring', 'Power trading', 'Demand side management', 'Renewable energy transition', 'Heat audit'].every((s) => tS.includes(s)) && tS.includes('Lead: not chosen yet') && tS.includes('15 Dec 2026 onwards'));

// ---- only the people on a project can open it
r = await ajeet.get(P);
check('S06 the lead can open his project', r.status === 200 && text(r.html).includes('Project lead'));
r = await ravi.get(P);
check('S07 a team member who is not on the project cannot open it', r.status === 404 && !r.html.includes('Debt syndication'));
r = await ravi.get('/projects');
check('S08 and their Projects page lists none', r.status === 200 && !r.html.includes('Satya Renewables') && r.html.includes('You are not on a project yet'));
r = await ajeet.get('/projects');
check('S09 the lead sees only his own project, in the list and in the left menu', r.html.includes('Satya Renewables') && !r.html.includes('Stellar Campa') && !r.html.includes('New project') && r.html.includes('class="sitelink"'));
r = await nobody.get(P);
check('S10 someone signed out is sent to sign in', r.url.pathname === '/login');
r = await ravi.get('/projects/no-such-project');
check('S11 a project that does not exist answers the same way', r.status === 404);

// ---- people
r = await ajeet.submit(`${P}?tab=people`, 'Add to project', { userId: raviId });
let got = await mails(1);
check('S12 the lead adds a team member, who is told by email', r.html.includes('Added Ravi Member to the project.') && to(got) === 'ravi:You are on the Satya Renewables project', to(got));
r = await ravi.get(P);
check('S13 the member can now open the project', r.status === 200 && text(r.html).includes('Project team'));
r = await ravi.get(`${P}?tab=people`);
check('S14 a member cannot add people or change the plan', !r.html.includes('Add team member') && !r.html.includes('Add client person') && !(await ravi.get(`${P}?tab=plan`)).html.includes('Add activity'));
r = await ajeet.get(`${P}?tab=people`);
check('S15 the lead cannot add the client\'s people or change the lead: only an admin can', !r.html.includes('Add client person') && !r.html.includes('Change lead') && r.html.includes('Add team member'));

// ---- the plan: activities, dates, key dates
r = await ajeet.get(`${P}?tab=plan`);
const acts = [...r.html.matchAll(/<li id="a-([0-9a-f]{12})"[^>]*><b>([^<]*)<\/b>/g)].map((m) => ({ id: m[1], title: m[2] }));
const streams = [...r.html.matchAll(/<option value="([0-9a-f]{12})">(\d)\. ([^<]*)<\/option>/g)].reduce((o, m) => ({ ...o, [m[2]]: m[1] }), {});
check('S16 the plan lists the 15 activities from the proposal', acts.length === 15 && acts[0].title.startsWith('Selection of the EPC contractor') && acts[1].title.startsWith('PVsyst analysis'), `${acts.length} ${acts[0]?.title}`);
const epc = acts[0], pvsyst = acts[1], dpr = acts[4];
const actForm = (a) => [`name="id" value="${a.id}"`, 'Save activity'];
r = await ajeet.submit(`${P}?tab=plan`, actForm(epc), { title: epc.title, streamId: streams[1], ownerId: raviId, start: day(-20), end: day(-5), progress: '40', note: 'Three EPC bids in hand.' });
got = await mails(1);
check('S17 the lead sets dates and an owner on an activity; the owner is told', r.html.includes('Activity saved.') && to(got).startsWith('ravi:Satya Renewables: you own Selection of the EPC contractor'), to(got));
r = await ajeet.submit(`${P}?tab=plan`, actForm(pvsyst), { title: pvsyst.title, streamId: streams[1], ownerId: ajeetId, start: day(-2), end: day(30), auto: 'on', progress: '0', note: '' });
r = await ajeet.submit(`${P}?tab=plan`, actForm(dpr), { title: dpr.title, streamId: streams[2], ownerId: '', start: day(40), end: day(90), auto: 'on', progress: '0', note: '' });
r = await ajeet.get(`${P}?tab=plan`);
const bars = [...r.html.matchAll(/class="g-bar ([a-z]*)" style="left:([\d.]+)%;width:([\d.]+)%" title="([^"]*)"/g)].map((m) => ({ tone: m[1], left: +m[2], width: +m[3], title: m[4] }));
check('S18 the Gantt chart draws a bar for each dated activity: late in red, under way, not started', bars.length === 3 && bars[0].tone === 'bad' && bars[0].title.includes('40% done, Ravi Member') && bars[1].tone === 'go' && bars[2].tone === '' && bars[2].left > bars[1].left && bars[1].left > bars[0].left, JSON.stringify(bars));
check('S19 the chart marks today, the months, the key dates, and the activities still without dates', r.html.includes('class="g-now"') && /class="g-track"><span style="flex:3[01]"/.test(r.html) && r.html.includes('Engagement starts') && (r.html.match(/class="g-none"/g) ?? []).length === 12);
r = await ajeet.submit(`${P}?tab=plan`, actForm(dpr), { title: dpr.title, streamId: streams[2], ownerId: '', start: day(40), end: day(30), progress: '0', note: '' });
check('S20 an end date before the start date is refused', r.html.includes('The end date is before the start date.'));
r = await ajeet.submit(`${P}?tab=plan`, actForm(dpr), { title: dpr.title, streamId: streams[2], ownerId: taraId, start: day(40), end: day(90), progress: '0', note: '' });
check('S21 an owner who is not on the project is refused', r.html.includes('The owner must be someone on this project.'));
r = await ajeet.submit(`${P}?tab=plan`, ['Add key date', 'placeholder="EPC contract awarded"'], { title: 'EPC contract awarded', date: day(12), streamId: streams[1] });
r = await ajeet.submit(`${P}?tab=plan`, ['Add key date', 'placeholder="EPC contract awarded"'], { title: 'Land survey received', date: day(-3), streamId: '' });
r = await ajeet.get(`${P}?tab=plan`);
const tp = text(r.html.slice(r.html.indexOf('id="keys"')));
check('S22 key dates are listed in date order, a past one as missed', tp.indexOf('Land survey received') < tp.indexOf('EPC contract awarded') && /Land survey received\s+Missed/.test(tp) && /EPC contract awarded\s+Coming/.test(tp), tp.match(/Key dates.{0,300}/)?.[0]);
const surveyId = r.html.match(/name="id" value="([0-9a-f]{12})"\/><input type="hidden" name="done" value="1"\/>[^<]*<button[^>]*>Mark as met/)?.[1];
const landForm = [...r.html.matchAll(/<li><span class="ps-when">[^<]*<\/span><b>Land survey received<\/b>[\s\S]*?name="id" value="([0-9a-f]{12})"/g)][0]?.[1];
r = await ajeet.submit(`${P}?tab=plan`, [`name="id" value="${landForm}"`, 'name="done" value="1"'], {});
check('S23 the lead marks a key date as met', r.html.includes('Key date marked as met.') && /Land survey received\s+Met/.test(text(r.html)), `${surveyId} ${landForm}`);
r = await ajeet.submit(`${P}?tab=plan`, ['Add work stream', 'name="part"'], { title: 'Land and approvals', part: 'a' });
check('S24 the lead adds a work stream, which becomes a side tab', r.html.includes('Work stream 6, Land and approvals, saved.') && text(r.html).includes('6 Land and approvals'));
r = await ravi.get(`${P}?tab=plan`);
check('S25 the owner of an activity may report its progress, and nothing else', r.html.includes('Report progress') && !r.html.includes('Set dates') && !r.html.includes('Add key date'));
r = await ravi.submit(`${P}?tab=plan`, actForm(epc), { title: 'Hijacked title', streamId: streams[5], start: day(1), end: day(2), progress: '60', note: 'Shortlist of two.' });
r = await ajeet.get(`${P}?tab=plan`);
check('S26 an owner\'s report changes progress and notes only', r.html.includes('60% done, Ravi Member') && r.html.includes('Shortlist of two.') && !r.html.includes('Hijacked title'));

// ---- tasks
const where = (a) => `a:${a.id}`;
r = await ajeet.submit(`${P}?tab=tasks`, ['Add task', 'name="where"'], { title: 'Collect EPC benchmark rates', details: 'From the last three tenders.', assigneeId: raviId, where: where(epc), priority: 'high', due: day(-1) });
got = await mails(1);
check('S27 the lead gives a task under an activity; the person is told by email with a link to it', r.html.includes('Task added for Ravi Member.') && to(got) === 'ravi:Ajeet Singh gave you a task on Satya Renewables: Collect EPC benchmark rates' && /\/projects\/satya-renewables\?tab=tasks&task=[0-9a-f]{12}/.test(got[0].text), to(got));
const t1 = got[0].text.match(/task=([0-9a-f]{12})/)[1];
await ajeet.submit(`${P}?tab=tasks`, ['Add task', 'name="where"'], { title: 'Run PVsyst for fixed tilt', details: '', assigneeId: ajeetId, where: where(pvsyst), priority: 'normal', due: day(6) });
await ajeet.submit(`${P}?tab=tasks`, ['Add task', 'name="where"'], { title: 'Run PVsyst for trackers', details: '', assigneeId: raviId, where: where(pvsyst), priority: 'normal', due: day(8) });
got = await mails(1);
const t3 = got[0].text.match(/task=([0-9a-f]{12})/)[1];
r = await ajeet.submit(`${P}?tab=tasks`, ['Add task', 'name="where"'], { title: 'Ask an outsider', details: '', assigneeId: taraId, where: where(pvsyst), priority: 'normal', due: '' });
check('S28 a task cannot be given to someone who is not on the project', r.html.includes('The person must be someone on this project.'));
r = await ravi.get(`${P}?tab=tasks`);
const tt = text(r.html);
check('S29 the task list shows open tasks by work stream, the late one marked', tt.includes('Collect EPC benchmark rates') && tt.includes('Late, due') && tt.includes('Run PVsyst for trackers') && /Open\s+3/.test(tt) && /Mine\s+2/.test(tt) && /Late\s+1/.test(tt), tt.match(/Open\s+\d+.{0,60}/)?.[0]);
r = await ravi.get('/');
check('S30 the left menu shows the project with the person\'s open tasks on it', /class="sitelink"[^>]*>.*?Satya Renewables.*?<small class="sitecount"[^>]*>2<\/small>/s.test(r.html));
r = await ravi.submit(`${P}?tab=tasks&task=${t3}`, [`name="id" value="${t3}"`, 'Close task'], { update: 'Tracker case gives 2.1% more energy.' });
got = await mails(1);
check('S31 the person closes a task with an update; the lead is told', r.html.includes('Task closed.') && to(got) === 'ajeet:Ravi Member closed a task on Satya Renewables: Run PVsyst for trackers', to(got));
r = await ajeet.get(`${P}?tab=plan`);
check('S32 an activity that follows its tasks shows 50% once one of its two tasks is closed', r.html.includes(`${pvsyst.title}: `) && new RegExp(`title="${pvsyst.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: [^"]*, 50% done, Ajeet Singh"`).test(r.html), r.html.match(/PVsyst[^"]*% done[^"]*/)?.[0]);
r = await ajeet.submit(`${P}?tab=tasks&task=${t1}`, [`name="id" value="${t1}"`, 'Add comment'], { text: 'Use the SECI tender as well.' });
got = await mails(1);
check('S33 a comment on a task reaches the person doing it', to(got) === 'ravi:Ajeet Singh commented on Satya Renewables: Collect EPC benchmark rates' && got[0].text.includes('Use the SECI tender as well.'), to(got));
r = await ravi.submit(`${P}?tab=tasks&task=${t3}&show=closed`, [`name="id" value="${t3}"`, 'Reopen'], {});
check('S34 a closed task can be reopened', r.html.includes('Task reopened.'));
r = await ravi.get(`${P}?tab=tasks&task=${t1}`);
check('S35 a member cannot delete tasks', !r.html.includes('Delete task'));

// ---- overview, calendar, heat map
r = await ajeet.get(P);
const to2 = text(r.html);
check('S36 the overview counts progress, open tasks and what is late', to2.includes('3 open tasks') && to2.includes('Activity late') && to2.includes('Task late') && to2.includes('12 activities have no dates yet') && to2.includes(`${day(0) > '2026-12-28' ? 3 : 2} late items`) && to2.includes('next key date: '), to2.match(/of the plan done.{0,200}/)?.[0]);
r = await ajeet.get(`${P}?tab=plan&view=calendar&m=${day(6).slice(0, 7)}`);
check('S37 the calendar shows that month\'s key dates, activity starts and ends, and tasks due', r.status === 200 && r.html.includes('class="cal-grid"') && (r.html.match(/class="cal-item /g) ?? []).length >= 2 && /class="cal-item task[^"]*"[^>]*title="Task due: Run PVsyst for fixed tilt"/.test(r.html), `${(r.html.match(/class="cal-item /g) ?? []).length}`);
check('S38 the calendar moves to the months before and after', r.html.includes('>Earlier<') && r.html.includes('>Later<') && /view=calendar&m=\d{4}-\d{2}/.test(r.html));
r = await ajeet.get(`${P}?tab=plan&view=heat`);
const th = text(r.html);
check('S39 the heat map has a row per person and counts their load by week', th.includes('Ajeet Singh') && th.includes('Ravi Member') && !th.includes('Tara Outside') && /class="h[1-4]"/.test(r.html) && (day(-1) < day(-((new Date(`${day(0)}T00:00:00Z`).getUTCDay() + 6) % 7)) ? /class="hbad">1</.test(r.html) : !/class="hbad">\d/.test(r.html)), r.html.match(/<tbody>.{0,500}/)?.[0]);

// ---- a work stream's own tab
r = await ajeet.get(`${P}?tab=s-${streams[1]}`);
const ts = text(r.html);
check('S40 a work stream tab shows its activities, key dates and tasks', ts.includes('Work stream 1, part A of the contract') && ts.includes('Notes and detailing') && ts.includes('Vetting of the plant design') && ts.includes('EPC contract awarded') && ts.includes('Collect EPC benchmark rates') && (r.html.match(/<li id="a-/g) ?? []).length === 4, ts.slice(0, 300));
r = await ajeet.submit(`${P}?tab=s-${streams[1]}`, ['Save work stream', `name="id" value="${streams[1]}"`], { title: 'Procurement, design vetting and PMC', part: 'A', note: 'Benchmark against the last three UP tenders.\nSite visits every fortnight.' });
check('S41 the lead writes the work stream\'s notes and detailing', r.html.includes('saved.') && r.html.includes('Benchmark against the last three UP tenders.'));

// ---- the client's own people
r = await asha.submit(`${P}?tab=people`, 'Add and send link', { name: 'Alok Client', email: 'alok@satya.example.test' });
got = await mails(1);
check('S42 an admin adds one of the client\'s people, who gets a sign-in link', r.html.includes('Added Alok Client.') && to(got) === 'alok:Your sign-in for the Satya Renewables project page', to(got));
const alokPw = pw();
r = await alok.submit(new URL(got[0].text.match(/https?:\/\/\S+\/invite\/[A-Za-z0-9_-]+/)[0]).pathname, 'Save password and sign in', { password: alokPw, confirm: alokPw });
check('S43 they choose a password and land on their project', r.url.pathname === P && text(r.html).includes('Signed in as Alok Client') && text(r.html).includes('Client'), r.url.pathname);
check('S44 they see the plan and tasks but nothing to change', !(await alok.get(`${P}?tab=plan`)).html.includes('Add activity') && !(await alok.get(`${P}?tab=tasks`)).html.includes('Add task') && (await alok.get(`${P}?tab=tasks`)).html.includes('Collect EPC benchmark rates') && !(await alok.get(`${P}?tab=people`)).html.includes('alok@satya.example.test'));
const walls = [];
for (const path of ['/', '/team', '/proposals', '/haldiram', '/activity', '/messages', '/clients', '/access', '/account', '/projects/stellar-campa', '/haldiram/login', '/proposals/new', '/agent']) {
  const x = await alok.get(path);
  const leaked = /Asha Admin|Tara Outside|Stellar Campa|New proposal|Who can open them/.test(x.html) && x.url.pathname !== P;
  if (leaked || (x.status === 200 && x.url.pathname !== P)) walls.push(`${path} -> ${x.status} ${x.url.pathname}`);
}
check('S45 the rest of the app stays closed to them: every other page sends them back to their project', walls.length === 0, walls.join(' | '));
r = await alok.get('/haldiram');
check('S46 the Haldiram page sends them back to their project, without naming anyone', r.url.pathname === P && !r.html.includes('Asha Admin'), r.url.pathname);
r = await alok.submit(`${P}?tab=tasks&task=${t1}`, [`name="id" value="${t1}"`, 'Add comment'], { text: 'Please include our 2025 tender too.' });
got = await mails(2);
check('S47 they can comment on a task; the team is told', r.html.includes('Comment added.') && to(got) === 'ajeet:Alok Client commented on Satya Renewables: Collect EPC benchmark rates | ravi:Alok Client commented on Satya Renewables: Collect EPC benchmark rates', to(got));
// A page still open from before must not let them change things: send the lead's forms as the client.
const closeForm = (await ajeet.get(`${P}?tab=tasks&task=${t1}`)).html.match(/<form[^>]*>(?:(?!<\/form>)[\s\S])*Close task[\s\S]*?<\/form>/)[0];
const actionId = closeForm.match(/name="(\$ACTION_ID_[0-9a-f]+)"/)?.[1];
const forge = async (b, marker, fields) => {
  // take the form from the lead's page (the client's page does not have it) and post it with the other person's cookies
  const page = await ajeet.get(`${P}?tab=${fields.__tab ?? 'tasks'}&task=${t1}`);
  const form = [...page.html.matchAll(/<form[^>]*>.*?<\/form>/gs)].map((m) => m[0]).find((f) => [].concat(marker).every((m) => f.includes(m)));
  const body = new FormData();
  for (const m of form.matchAll(/<input type="hidden" name="([^"]*)"(?: value="([^"]*)")?/g)) body.append(m[1], m[2] ?? '');
  for (const [k, v] of Object.entries(fields)) if (k !== '__tab') { body.delete(k); body.append(k, v); }
  return b.request(`${P}?tab=${fields.__tab ?? 'tasks'}`, { method: 'POST', body });
};
r = await forge(alok, [`name="id" value="${t1}"`, 'Close task'], { update: 'Closed by the client.' });
check('S48 a client cannot close a task even by sending the form directly', r.html.includes('Only the person doing the task') && (await ajeet.get(`${P}?tab=tasks`)).html.includes('Collect EPC benchmark rates'), `${actionId} ${text(r.html).slice(0, 200)}`);
r = await forge(alok, ['Add key date', 'placeholder="EPC contract awarded"'], { __tab: 'plan', title: 'Forged date', date: day(3) });
check('S49 nor change the plan', r.html.includes('Only the project lead or an admin can change the plan.') && !(await ajeet.get(`${P}?tab=plan`)).html.includes('Forged date'));
r = await forge(tara, ['Add key date', 'placeholder="EPC contract awarded"'], { __tab: 'plan', title: 'Outsider date', date: day(3) });
check('S50 a team member who is not on the project cannot change it by sending its forms', !(await ajeet.get(`${P}?tab=plan`)).html.includes('Outsider date'), text(r.html).slice(0, 160));
r = await forge(ravi, ['Add key date', 'placeholder="EPC contract awarded"'], { __tab: 'plan', title: 'Member date', date: day(3) });
check('S51 a member cannot change the plan by sending the lead\'s form', r.html.includes('Only the project lead or an admin can change the plan.'));

// ---- Haldiram's people and project people stay apart
await asha.submit('/', 'Add client', { name: 'Haldiram', color: '0' });
r = await asha.submit(`${P}?tab=people`, 'Add and send link', { name: 'Dup Person', email: 'ajeet@example.test' });
check('S52 a client person cannot reuse the email of someone who already signs in', r.html.includes('Someone with that email can already sign in.'));
r = await asha.submit('/team', 'Add person', { name: 'Alok Again', email: 'alok@satya.example.test', role: 'member' });
check('S53 and a team member cannot be added with a client person\'s email', r.html.includes('That email belongs to a client’s person on a project.'), text(r.html).slice(0, 200));
await mails(0);

// ---- removing access
r = await asha.submit(`${P}?tab=people`, ['Remove access', 'name="op" value="off"'], {});
check('S54 an admin removes the client person\'s access', r.html.includes('Alok Client can no longer sign in.'));
r = await alok.get(P);
check('S55 they are signed out at once', r.url.pathname === '/login');
r = await ajeet.submit(`${P}?tab=people`, ['Remove from project', `name="userId" value="${raviId}"`], {});
check('S56 a member who still holds open work cannot be removed', r.html.includes('They still hold') && r.html.includes('open items here'), text(r.html).match(/They still hold[^.]*\./)?.[0]);
r = await asha.submit(`${P}?tab=people`, 'Save lead', { userId: raviId });
got = await mails(1);
r = await ajeet.get(P);
check('S57 an admin changes the lead; the earlier lead stays on as a member', to(got) === 'ravi:You lead the Satya Renewables project' && text(r.html).includes('Lead: Ravi Member') && text(r.html).includes('Project team') && !(await ajeet.get(`${P}?tab=plan`)).html.includes('Add key date'), to(got));

// ---- a new project
r = await asha.submit('/projects', 'Open project', { name: 'Moon Beverages Dasna', place: 'Ghaziabad', start: day(0), end: day(200), leadId: ajeetId, about: 'Open access savings.' });
got = await mails(1);
check('S58 an admin opens a new project with a lead, who is told', r.url.pathname === '/projects/moon-beverages-dasna' && text(r.html).includes('Lead: Ajeet Singh') && to(got) === 'ajeet:You lead the Moon Beverages Dasna project', `${r.url.pathname} ${to(got)}`);
r = await asha.submit('/projects', 'Open project', { name: 'moon beverages dasna', place: '', start: day(0), end: '', leadId: '', about: '' });
check('S59 a second project with the same name is refused', r.html.includes('There is already a project with that name.'));
r = await ajeet.submit('/projects/moon-beverages-dasna?tab=plan', ['Add work stream', 'name="part"'], { title: 'Open access', part: '' });
r = await ajeet.submit('/projects/moon-beverages-dasna?tab=plan', ['Add activity', 'name="streamId"'], { title: 'File the open access application', streamId: r.html.match(/<option value="([0-9a-f]{12})">1\. Open access/)[1], ownerId: ajeetId, start: day(1), end: day(20), auto: 'on', progress: '0', note: '' });
check('S60 its lead builds the plan from nothing: a work stream, then an activity with dates', r.html.includes('Activity saved.') && r.html.includes('class="g-bar '));
r = await ravi.get('/projects/moon-beverages-dasna');
check('S61 and it is closed to people who are not on it', r.status === 404);
r = await ajeet.get(`${P}?tab=plan&view=gantt&act=zzz&m=bad&task=%3Cscript%3E`);
check('S62 odd values in the address do no harm', r.status === 200 && !r.html.includes('<script>alert'));

// ---- baseline, slippage and activities that wait for others (Ravi leads Satya now)
const save = (a, streamNo, start, end, more = {}) => ravi.submit(`${P}?tab=plan`, actForm(a), { title: a.title, streamId: streams[streamNo], ownerId: '', start, end, auto: 'on', progress: '0', note: '', ...more });
r = await ravi.get(`${P}?tab=plan`);
check('S63 before a baseline is set the plan says so', text(r.html).includes('No baseline yet.') && !r.html.includes('class="g-base"'));
r = await ravi.submit(`${P}?tab=plan`, 'Set the baseline', {});
check('S64 the lead freezes today\'s dates as the baseline', r.html.includes('Baseline set from the dates of 3 activities.') && text(r.html).includes('Baseline set on') && text(r.html).includes('by Ravi Member'), text(r.html).match(/Baseline set[^.]*\./)?.[0]);
r = await save(dpr, 2, day(40), day(100));
check('S65 an activity that now ends later shows how far it has slipped, with its baseline drawn under the bar', text(r.html).includes('Slipped 10 days') && (r.html.match(/class="g-base"/g) ?? []).length === 1 && /title="Baseline: [^"]* to [^"]*"/.test(r.html), text(r.html).match(/Slipped[^<]{0,30}/)?.[0]);
r = await ravi.get(P);
check('S66 the overview lists it under needs attention', /Slipped\s+Bankable detailed project report/.test(text(r.html)) && text(r.html).includes('now ends'), text(r.html).match(/Needs attention.{0,300}/)?.[0]);
r = await save(pvsyst, 1, day(-2), day(25));
check('S67 an activity that now ends sooner shows as ahead of the baseline', text(r.html).includes('5 days ahead of baseline'));
r = await save(dpr, 2, day(20), day(100), { afterId: pvsyst.id });
check('S68 an activity planned to start before the one it waits for ends is flagged', text(r.html).includes('Starts before PVsyst analysis') && /Order\s+Bankable detailed project report/.test(text((await ravi.get(P)).html)), text(r.html).match(/Starts before[^<]{0,60}/)?.[0]);
r = await save(pvsyst, 1, day(-2), day(25), { afterId: dpr.id });
check('S69 two activities cannot wait for each other', r.html.includes('Those activities would be waiting for each other in a circle.'));
r = await save(dpr, 2, day(40), day(100), { afterId: pvsyst.id });
check('S70 once it starts after the other ends, the plan just says what it follows', !text(r.html).includes('Starts before PVsyst analysis') && text(r.html).includes('after PVsyst analysis'));
{
  const page = await ravi.get(`${P}?tab=plan`);
  const form = [...page.html.matchAll(/<form[^>]*>.*?<\/form>/gs)].map((m) => m[0]).find((f) => f.includes('Replace the baseline'));
  const body = new FormData();
  for (const m of form.matchAll(/<input type="hidden" name="([^"]*)"(?: value="([^"]*)")?/g)) body.append(m[1], m[2] ?? '');
  r = await ajeet.request(`${P}?tab=plan`, { method: 'POST', body });
  check('S71 a member cannot set the baseline, on the page or by sending the form', r.html.includes('Only the project lead or an admin can change the plan.') && !(await ajeet.get(`${P}?tab=plan`)).html.includes('Replace the baseline'));
}
r = await ravi.submit(`${P}?tab=plan`, 'Replace the baseline', {});
check('S72 a new baseline clears the slippage shown so far', r.html.includes('Baseline set from the dates of 3 activities.') && !text(r.html).includes('Slipped') && !text(r.html).includes('ahead of baseline') && !r.html.includes('class="g-base"'));
done();
