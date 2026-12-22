// Tagging teammates on a task, on a local copy with a stand-in mail service (no real email leaves this machine).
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

const asha = new Browser(), ravi = new Browser(), tara = new Browser();
const ashaPw = pw();
await asha.submit('/setup', 'Create admin account', { code: process.env.SETUP_CODE, name: 'Asha Admin', email: 'asha@example.test', password: ashaPw, confirm: ashaPw });
const join = async (b, name, email) => {
  await asha.submit('/team', 'Add person', { name, email, role: 'member' });
  const m = (await mails(1))[0];
  const link = new URL(m.text.match(/https?:\/\/\S+\/invite\/[A-Za-z0-9_-]+/)[0]).pathname;
  const p = pw();
  if (b) await b.submit(link, 'Save password and sign in', { password: p, confirm: p });
};
await join(ravi, 'Ravi Member', 'ravi@example.test');
await join(tara, 'Tara Third', 'tara@example.test');
await join(null, 'Imran Fourth', 'imran@example.test');
let r = await asha.get('/');
const idOf = (name) => r.html.match(new RegExp(`<option value="([0-9a-f]{12})">${name}`))[1];
const ashaId = idOf('Asha Admin'), raviId = idOf('Ravi Member'), taraId = idOf('Tara Third'), imranId = idOf('Imran Fourth');
await asha.submit('/', 'Add client', { name: 'Haldiram', color: '0' });

r = await asha.get('/');
check('G01 the new-task form offers teammates to tag', r.html.includes('Tag teammates, optional') && r.html.includes(`name="tagIds" value="${taraId}"`));
r = await asha.submit('/', 'Assign task', { title: 'Bihta DG vs BESS note', details: '', assigneeId: raviId, priority: 'normal', due: '', project: 'Haldiram', tagIds: [taraId, imranId, raviId] });
let got = await mails(3);
check('G02 assigning with tags emails the assignee and each tagged person once', to(got) === 'imran:Asha Admin tagged you: Bihta DG vs BESS note | ravi:Asha Admin assigned you: Bihta DG vs BESS note | tara:Asha Admin tagged you: Bihta DG vs BESS note', to(got));
const tagMail = got.find((m) => m.to[0].startsWith('tara'));
check('G03 the tag email says who is doing it', tagMail?.text.includes('so you know Ravi Member is doing it'), tagMail?.text);
const id = (await asha.get('/?q=Bihta')).html.match(/name="id" value="([0-9a-f]{12})"/)[1];
r = await asha.get(`/?task=${id}`);
check('G04 the task shows who is tagged, and not the assignee', /Tagged: .*Tara Third.*Imran Fourth/s.test(r.html.match(/<p class="meta tagged">.*?<\/p>/s)?.[0] ?? '') && !(r.html.match(/<p class="meta tagged">.*?<\/p>/s)?.[0] ?? '').includes('Ravi'));

r = await tara.get('/?view=tagged');
check('G05 Tara sees it under Tagged me, with a count in the menu', r.html.includes('Bihta DG vs BESS note') && /Tagged me <span>1<\/span>/.test(r.html), (r.html.match(/Tagged me[^<]*<span>\d+/) ?? [''])[0]);
r = await ravi.get('/?view=tagged');
check('G06 Ravi, who is doing it, does not see it under Tagged me', !r.html.includes('Bihta DG vs BESS note'));

r = await ravi.submit(`/?task=${id}`, 'Save tags', { tagIds: [taraId, ashaId] });
got = await mails(1);
check('G07 the assignee can change tags; only the newly tagged person is emailed', r.html.includes('Tagged.') && to(got) === 'asha:Ravi Member tagged you: Bihta DG vs BESS note', to(got));
check('G08 Imran is off the task’s tags, Asha is on', (() => { const l = (r.html.match(/<p class="meta tagged">.*?<\/p>/s) ?? [''])[0]; return l.includes('Asha') && !l.includes('Imran'); })());

r = await ravi.submit(`/?task=${id}`, 'Post comment', { text: 'Draft is in the folder.' });
got = await mails(2);
check('G09 a comment reaches the assigner and the tagged people', to(got) === 'asha:Ravi Member commented: Bihta DG vs BESS note | tara:Ravi Member commented: Bihta DG vs BESS note', to(got));

r = await tara.get(`/?task=${id}`);
check('G10 someone only tagged gets Untag me, not the tag form', r.html.includes('Untag me') && !r.html.includes('Save tags'));
r = await tara.submit(`/?task=${id}`, 'Untag me', {});
check('G11 they can take themselves off', r.html.includes('You are no longer tagged') && !(await tara.get('/?view=tagged')).html.includes('Bihta DG'));
r = await tara.get(`/?task=${id}`);
check('G12 once off, they get neither control', !r.html.includes('Untag me') && !r.html.includes('Save tags'));

await asha.submit(`/?task=${id}`, 'Save tags', { tagIds: [taraId, ashaId] });
await mails(1);
r = await asha.submit(`/?task=${id}`, 'Save changes', { assigneeId: taraId });
await mails(2);
r = await asha.get(`/?task=${id}`);
const tagLine = r.html.match(/<p class="meta tagged">.*?<\/p>/s)?.[0] ?? '';
check('G13 moving the task to a tagged person takes them off the tags', !tagLine.includes('Tara') && tagLine.includes('You'), tagLine);

await asha.submit(`/?task=${id}`, 'Save tags', { tagIds: [ashaId, imranId] });
await mails(1);
r = await tara.submit(`/?task=${id}`, 'Close task', { update: 'Sent the note to the plant.' });
got = await mails(2);
check('G14 closing tells the assigner and the tagged people (not the closer)', to(got) === 'asha:Closed: Bihta DG vs BESS note | imran:Closed: Bihta DG vs BESS note', to(got));
r = await asha.get(`/?task=${id}`);
check('G15 a closed task offers no tag button', !r.html.includes('Save tags'));

server.close();
done();
