// Checks the task emails on a local copy. A stand-in for the mail service runs inside this script and records
// what the app tries to send, so no real email leaves this machine. Start the app with
//   RESEND_API_KEY=<any made-up test value> MAIL_API_URL=http://127.0.0.1:3222/emails APP_URL=<the BASE below>
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { Browser, check, done } from './lib.mjs';

const base = process.env.BASE;
const pw = () => randomBytes(12).toString('base64url');
const box = [];
const mode = { fail: 0, refuseReplyTo: false, delay: 0 };
const server = createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => (raw += chunk));
  req.on('end', async () => {
    const mail = JSON.parse(raw);
    if (mode.delay) await new Promise((r) => setTimeout(r, mode.delay));
    if (mode.fail) { res.writeHead(mode.fail).end('{"message":"down"}'); return; }
    if (mode.refuseReplyTo && 'reply_to' in mail) { res.writeHead(422).end('{"message":"unknown field"}'); return; }
    box.push({ ...mail, auth: req.headers.authorization });
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"id":"test"}');
  });
});
await new Promise((r) => server.listen(3222, '127.0.0.1', r));

// Waits until `n` emails have arrived, then a little longer to catch any that should not have been sent.
async function mails(n) {
  for (let i = 0; i < 40 && box.length < n; i++) await new Promise((r) => setTimeout(r, 100));
  await new Promise((r) => setTimeout(r, 500));
  return box.splice(0);
}
const to = (list) => list.map((m) => m.to[0]).sort().join(',');

const health = await (await fetch(new URL('/api/health', base))).json();
check('M01 health reports email sending as on', health.mail === 'on', JSON.stringify(health));

const asha = new Browser(), ravi = new Browser(), tara = new Browser();
const ashaPw = pw(), raviPw = pw(), taraPw = pw();
await asha.submit('/setup', 'Create admin account', { code: process.env.SETUP_CODE, name: 'Asha Admin', email: 'asha@example.test', password: ashaPw, confirm: ashaPw });
check('N00 first setup sends no email', (await mails(0)).length === 0);
let r = await asha.submit('/team', 'Add person', { name: 'Ravi Member', email: 'ravi@example.test', role: 'member' });
let got = await mails(1);
check('N01 adding a person emails them their sign-in link', got.length === 1 && got[0].to[0] === 'ravi@example.test' && got[0].subject === 'Asha Admin added you to jouleWise Tasks', JSON.stringify(got.map((m) => [m.to, m.subject])));
check('N02 the admin is told the link is on its way', r.html.includes('Added Ravi Member. Their sign-in link is on its way to ravi@example.test.'));
r = await asha.submit('/team', 'Add person', { name: 'Tara Third', email: 'tara@example.test', role: 'member' });
await mails(1);
const links = [...r.html.matchAll(/value="[^"]*(\/invite\/[A-Za-z0-9_-]+)"/g)].map((m) => m[1]);
const linkIn = (mail) => new URL(mail.text.match(/https?:\/\/\S+\/invite\/[A-Za-z0-9_-]+/)[0]).pathname;
check('N03 the emailed link is the one shown on the Team page', linkIn(got[0]) === links[0] && got[0].html.includes(`${base}${links[0]}"`), linkIn(got[0]));
check('N04 the email says the link works once, when it ends, and the sign-in email', /The link works once, until \d+ \w+\. Your sign-in email is ravi@example\.test\./.test(got[0].text), got[0].text);
r = await ravi.submit(linkIn(got[0]), 'Save password and sign in', { password: raviPw, confirm: raviPw });
check('N05 the emailed link lets the new person choose a password and lands them signed in', r.url.pathname === '/' && r.html.includes('Ravi Member'));
r = await asha.submit('/team', 'Add person', { name: 'Copy Cat', email: 'ravi@example.test', role: 'member' });
check('N06 a refused add (email already on the team) sends nothing', r.html.includes('already on the team') && (await mails(0)).length === 0);
r = await asha.get('/');
const idOf = (name) => r.html.match(new RegExp(`<option value="([0-9a-f]{12})">${name}`))[1];
const ashaId = idOf('Asha Admin'), raviId = idOf('Ravi Member'), taraId = idOf('Tara Third');
const taskId = async (who, title) => (await who.get(`/?q=${encodeURIComponent(title)}`)).html.match(/name="id" value="([0-9a-f]{12})"/)[1];

// Assign
await asha.submit('/', 'Add client', { name: 'Haldiram', color: '0' });
await asha.submit('/', 'Add client', { name: 'Haldiram Noida', color: '0', different: 'on' }); // looks like Haldiram, so it needs the "different client" tick
r = await asha.submit('/', 'Assign task', { title: 'Prepare <b>BESS</b> quote', details: 'Use the 250 kW sheet.', assigneeId: raviId, priority: 'high', due: '2030-01-15', project: 'Haldiram' });
got = await mails(1);
const quote = await taskId(asha, 'BESS');
if (process.env.DUMP && got[0]) writeFileSync(process.env.DUMP, got[0].html);
check('M03 assigning a task emails the assignee, once', r.html.includes('Task assigned.') && got.length === 1 && got[0].to[0] === 'ravi@example.test', to(got));
check('M04 subject names who assigned and the task', got[0]?.subject === 'Asha Admin assigned you: Prepare <b>BESS</b> quote', got[0]?.subject);
check('M05 email links to that one task', got[0]?.html.includes(`/?task=${quote}"`) && got[0]?.text.includes(`/?task=${quote}`));
check('M06 email shows priority, due date, project and details', ['High priority', 'Due 15 Jan', 'Haldiram', 'Use the 250 kW sheet.'].every((part) => got[0]?.text.includes(part)), got[0]?.text);
check('M07 task text is escaped in the HTML email', got[0]?.html.includes('Prepare &lt;b&gt;BESS&lt;/b&gt; quote') && !got[0]?.html.includes('<b>BESS</b>'));
check('M08 replies go to the person who assigned', got[0]?.reply_to === 'asha@example.test');
check('M09 the sender address and the key header are set', /tasks@joulewise\.tech/.test(got[0]?.from) && got[0]?.auth?.startsWith('Bearer '), got[0]?.from);
check('M10 a person who has not signed in yet still gets the email', (await asha.submit('/', 'Assign task', { title: 'Tara first task', details: '', assigneeId: taraId, priority: 'normal', due: '', project: 'Haldiram' })) && to(await mails(1)) === 'tara@example.test');
await asha.submit('/', 'Assign task', { title: 'Note to self', details: '', assigneeId: ashaId, priority: 'normal', due: '', project: 'Haldiram' });
check('M11 assigning a task to yourself sends nothing', (await mails(0)).length === 0);

// Close and reopen
r = await ravi.submit(`/?task=${quote}`, 'Close task', { update: 'Quote sent, Rs 1.4 crore, copy in the drive.' });
got = await mails(1);
check('M12 closing emails the assigner, not the person who closed', r.html.includes('Task closed') && to(got) === 'asha@example.test', to(got));
check('M13 that email carries the closing update', got[0]?.subject === 'Closed: Prepare <b>BESS</b> quote' && got[0]?.text.includes('Closing update:\nQuote sent, Rs 1.4 crore, copy in the drive.'), got[0]?.text);
r = await asha.submit(`/?task=${quote}`, 'Reopen', {});
got = await mails(1);
check('M14 reopening emails the assignee', to(got) === 'ravi@example.test' && got[0]?.subject.startsWith('Reopened: '), to(got));

// Edit
const edit = (fields) => asha.submit(`/?task=${quote}`, 'Save changes', { title: 'Prepare <b>BESS</b> quote', details: 'Use the 250 kW sheet.', assigneeId: raviId, priority: 'high', due: '2030-01-15', project: 'Haldiram', ...fields });
await edit({ assigneeId: taraId });
got = await mails(2);
check('M15 reassigning emails the new assignee and tells the old one', to(got) === 'ravi@example.test,tara@example.test', to(got));
check('M16 the old assignee is told who has it now', got.find((m) => m.to[0] === 'ravi@example.test')?.text.includes('moved this task to Tara Third'));
await edit({ assigneeId: taraId, due: '2030-02-01' });
got = await mails(1);
check('M17 changing the due date emails the assignee', to(got) === 'tara@example.test' && got[0]?.subject.startsWith('Changed: ') && got[0]?.text.includes('Due 1 Feb'), to(got));
await edit({ assigneeId: taraId, due: '2030-02-01', project: 'Haldiram Noida' });
check('M18 changing only the project sends nothing', (await mails(0)).length === 0);

// A third person closes: both sides hear about it
await ravi.submit('/', 'Assign task', { title: 'Collect bills', details: '', assigneeId: taraId, priority: 'normal', due: '', project: 'Haldiram' });
await mails(1);
const bills = await taskId(asha, 'Collect bills');
await asha.submit(`/?task=${bills}`, 'Close task', { update: 'Closed by admin, bills received.' });
got = await mails(2);
check('M19 an admin closing someone else’s task emails both the assigner and the assignee', to(got) === 'ravi@example.test,tara@example.test', to(got));

// The off switch
await tara.submit(links[1], 'Save password and sign in', { password: taraPw, confirm: taraPw });
r = await tara.get('/account');
check('M20 Account shows task emails as on', r.html.includes('Turn emails off'));
r = await tara.submit('/account', 'Turn emails off', {});
check('M21 a person can turn their task emails off', r.html.includes('Task emails are off.') && r.html.includes('Turn emails on'));
await edit({ assigneeId: taraId, due: '2030-03-01', project: 'Haldiram Noida' });
check('M22 nothing is sent to someone who turned emails off', (await mails(0)).length === 0);
await tara.submit('/account', 'Turn emails on', {});
await edit({ assigneeId: taraId, due: '2030-03-05', project: 'Haldiram Noida' });
check('M23 turning emails back on works', to(await mails(1)) === 'tara@example.test');

// Ratings
await tara.submit('/', 'Assign task', { title: 'Rate me', details: '', assigneeId: ashaId, priority: 'normal', due: '', project: 'Haldiram' });
await mails(1);
const rateId = await taskId(asha, 'Rate me');
await asha.submit(`/?task=${rateId}`, 'Close task', { update: 'All done.' });
await mails(1);
await tara.submit(`/?task=${rateId}`, 'Save rating', { stars: '5', note: 'Fast and careful.' });
got = await mails(1);
check('N13 a rating emails the person who did the work, with the stars and the comment', to(got) === 'asha@example.test' && got[0]?.subject === '★★★★★ from Tara Third: Rate me' && got[0]?.text.includes('Comment:\nFast and careful.'), got[0]?.subject);

await asha.submit('/', 'Assign task', { title: 'Praise me', details: '', assigneeId: taraId, priority: 'normal', due: '', project: 'Haldiram' });
await mails(1);
const praiseId = await taskId(asha, 'Praise me');
await tara.submit(`/?task=${praiseId}`, 'Close task', { update: 'Finished.' });
await mails(1);
await asha.submit(`/?task=${praiseId}`, 'Post shout-out', { note: 'Went the extra mile.' });
got = await mails(1);
check('N14 a shout-out emails the person it is for', to(got) === 'tara@example.test' && got[0]?.subject === 'Shout-out from Asha Admin: Praise me' && got[0]?.text.includes('Shout-out:\nWent the extra mile.'), got[0]?.subject);

// Password reset and new sign-in links
r = await asha.submit('/team', 'value="link"', { id: raviId });
got = await mails(1);
check('N07 a password reset link is emailed to the person', to(got) === 'ravi@example.test' && got[0]?.subject === 'Reset your jouleWise Tasks password' && r.html.includes('is on its way to ravi@example.test'), JSON.stringify(got.map((m) => [m.to, m.subject])));
const fresh = new Browser(), newPw = pw();
r = await fresh.submit(linkIn(got[0]), 'Save password and sign in', { password: newPw, confirm: newPw });
check('N08 the reset link works', r.url.pathname === '/' && r.html.includes('Ravi Member'));
r = await fresh.get(linkIn(got[0]));
check('N09 the reset link cannot be used twice', !r.html.includes('Save password and sign in') || r.html.includes('expired or was already used'));
await tara.submit('/account', 'Turn emails off', {});
await asha.submit('/team', 'value="link"', { id: taraId });
got = await mails(1);
check('N10 a link email still reaches someone who turned task emails off', to(got) === 'tara@example.test');
await tara.submit('/account', 'Turn emails on', {});
await asha.submit('/team', 'value="link"', { id: ashaId });
check('N11 an admin can email a reset link to themselves', to(await mails(1)) === 'asha@example.test');

// Deactivated people
await fresh.submit('/', 'Assign task', { title: 'Ravi asks Asha', details: '', assigneeId: ashaId, priority: 'normal', due: '', project: 'Haldiram' });
await mails(1);
await asha.submit('/team', 'value="deactivate"', {});
const asks = await taskId(asha, 'Ravi asks Asha');
r = await asha.submit(`/?task=${asks}`, 'Close task', { update: 'Done after Ravi left.' });
check('M24 a deactivated person gets no email', r.html.includes('Task closed') && (await mails(0)).length === 0);
r = await asha.submit('/team', 'value="link"', { id: raviId });
check('N12 no link can be created or emailed for a deactivated person', r.html.includes('Reactivate this person') && (await mails(0)).length === 0);

// The mail service misbehaving must never break or slow the app
mode.refuseReplyTo = true;
await asha.submit('/', 'Assign task', { title: 'Fallback check', details: '', assigneeId: taraId, priority: 'normal', due: '', project: 'Haldiram' });
got = await mails(1);
check('M25 if the service refuses the reply address, the email still goes without it', got.length === 1 && !('reply_to' in got[0]));
mode.refuseReplyTo = false;
mode.fail = 500;
r = await asha.submit('/', 'Assign task', { title: 'Service down check', details: '', assigneeId: taraId, priority: 'normal', due: '', project: 'Haldiram' });
check('M26 the task is saved even when the mail service is down', r.html.includes('Task assigned.') && r.html.includes('Service down check') && (await mails(0)).length === 0);
mode.fail = 0;
mode.delay = 2500;
const began = Date.now();
r = await asha.submit('/', 'Assign task', { title: 'Slow service check', details: '', assigneeId: taraId, priority: 'normal', due: '', project: 'Haldiram' });
const took = Date.now() - began;
check('M27 a slow mail service does not slow the click', r.html.includes('Task assigned.') && took < 1500, `${took} ms`);
mode.delay = 0;
check('M28 the delayed email still arrives', to(await mails(1)) === 'tara@example.test');


// Comment threads: everyone in the thread hears about a new comment, except the person who wrote it.
const kiran = new Browser(), kiranPw = pw();
await asha.submit('/team', 'Add person', { name: 'Kiran Fourth', email: 'kiran@example.test', role: 'member' });
await kiran.submit(linkIn((await mails(1))[0]), 'Save password and sign in', { password: kiranPw, confirm: kiranPw });
const kiranId = (await asha.get('/')).html.match(/<option value="([0-9a-f]{12})">Kiran Fourth/)[1];
await asha.submit('/', 'Assign task', { title: 'Thread check', details: '', assigneeId: kiranId, priority: 'normal', due: '', project: 'Haldiram' });
await mails(1);
const thread = (await asha.get('/?q=Thread%20check&layout=list')).html.match(/name="id" value="([0-9a-f]{12})"/)[1];
const page = `/?task=${thread}&layout=list`;
await tara.submit(page, 'Post comment', { text: 'I have the meter data for this.' });
got = await mails(2);
check('M29 a comment from someone new emails the assignee and the assigner', to(got) === 'asha@example.test,kiran@example.test' && got[0]?.subject === 'Tara Third commented: Thread check', to(got));
await kiran.submit(page, 'Post comment', { text: 'Thanks, please share it.' });
got = await mails(2);
check('M30 a reply emails everyone earlier in the thread, not the writer', to(got) === 'asha@example.test,tara@example.test' && got.every((m) => m.text.includes('Thanks, please share it.')), to(got));
await asha.submit(page, 'Post comment', { text: 'Good, go ahead.' });
got = await mails(2);
check('M31 each person in the thread gets one email', to(got) === 'kiran@example.test,tara@example.test', to(got));
await tara.submit('/account', 'Turn emails off', {});
await kiran.submit(page, 'Post comment', { text: 'Done.' });
got = await mails(1);
check('M32 someone in the thread with emails off gets nothing', to(got) === 'asha@example.test', to(got));
await tara.submit('/account', 'Turn emails on', {});
server.close();
done();
