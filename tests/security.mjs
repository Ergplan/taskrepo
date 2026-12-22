// Round 4: permissions and security on a local copy. A member forges every admin-only or owner-only request with
// forms taken from an admin's page; Claude tokens are tampered with; script and HTML are typed everywhere.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { Browser, check, done } from './lib.mjs';

const BASE = process.env.BASE, DATA = process.env.DATA_DIR;
const state = () => JSON.parse(fs.readFileSync(`${DATA}/state.json`, 'utf8'));
const save = (s) => fs.writeFileSync(`${DATA}/state.json`, JSON.stringify(s));
const pw = () => crypto.randomBytes(9).toString('base64url');
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const raw = async (b, path) => (await fetch(new URL(path, BASE), { headers: { cookie: [...b.jar].map(([k, v]) => `${k}=${v}`).join('; ') } })).text();
const task = (title) => state().tasks.find((t) => t.title === title);

// a form taken from one person's page, posted with another person's cookies
async function forge(owner, as, path, marker, fields = {}) {
  const page = await owner.get(path);
  const form = [...page.html.matchAll(/<form[^>]*>.*?<\/form>/gs)].map((m) => m[0]).find((f) => f.includes(marker));
  if (!form) throw new Error(`no form with ${marker} on ${path}`);
  const body = new FormData();
  for (const m of form.matchAll(/<input type="hidden" name="([^"]*)"(?: value="([^"]*)")?/g)) body.append(m[1], m[2] ?? '');
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  return as.request(path, { method: 'POST', body });
}

// --- people: admin Asha; members Ravi, Tara, Mohan
const asha = new Browser(), passes = {};
passes.asha = pw();
await asha.submit('/setup', 'Create admin account', { code: process.env.SETUP_CODE, name: 'Asha Verma', email: 'asha@example.test', password: passes.asha, confirm: passes.asha });
const people = { asha };
for (const name of ['Ravi Kumar', 'Tara Singh', 'Mohan Das']) {
  const key = name.split(' ')[0].toLowerCase();
  await asha.submit('/team', 'Add person', { name, email: `${key}@example.test`, role: 'member' });
  const b = new Browser(); passes[key] = pw();
  await b.submit(`/invite/${state().users.find((u) => u.name === name).invite}`, 'Save password', { password: passes[key], confirm: passes[key] });
  people[key] = b;
}
const { ravi, tara, mohan } = people;
const id = (name) => state().users.find((u) => u.name.startsWith(name)).id;
const assign = (b, fields) => b.submit('/?layout=list', 'Assign task', { details: '', priority: 'normal', due: '', project: 'Celebrations', repeat: '', steps: 'Pull bills', ...fields });
await assign(asha, { title: 'Closed by Tara', assigneeId: id('Tara') });
await assign(asha, { title: 'Open for Tara', assigneeId: id('Tara') });
await tara.submit(`/?task=${task('Closed by Tara').id}`, 'Close task', { update: 'Done' });
await asha.submit('/', 'Add client', { name: 'Haldiram', color: '0' });
await wait(1200);
check('P00 setup: admin, three members, two tasks, one client', state().users.length === 4 && state().tasks.length === 2 && state().folders.some((f) => f.name === 'Haldiram'));

// --- Mohan, uninvolved member, forges every protected action
const closed = task('Closed by Tara'), open = task('Open for Tara');
const before = JSON.stringify(state());
let r;
r = await forge(asha, mohan, `/?task=${closed.id}`, 'Delete task'); check('F01 member cannot delete a task', !!task('Closed by Tara') && r.html.includes('Only an admin can delete'));
r = await forge(asha, mohan, `/?task=${closed.id}`, 'Post shout-out', { note: 'forged' }); check('F02 member cannot give a shout-out', !task('Closed by Tara').shout && r.html.includes('Only an admin can give a shout-out'));
r = await forge(asha, mohan, `/?task=${closed.id}`, 'Save rating', { stars: '5', note: 'forged' }); check('F03 only the assigner can rate', !task('Closed by Tara').rating && r.html.includes('Only the person who assigned this task can rate it'));
r = await forge(asha, mohan, `/?task=${open.id}`, 'Save changes', { title: 'Hijacked', assigneeId: id('Mohan') }); check('F04 member cannot edit someone else\'s task', task('Open for Tara')?.assigneeId === id('Tara') && r.html.includes('Only the person who assigned this task can change it'));
r = await forge(asha, mohan, `/?task=${open.id}`, 'Close task', { update: 'forged close' }); check('F05 uninvolved member cannot close', task('Open for Tara').status === 'open' && r.html.includes('Only the assignee, the assigner or an admin can close'));
r = await forge(asha, mohan, `/?task=${closed.id}`, 'Reopen'); check('F06 uninvolved member cannot reopen', task('Closed by Tara').status === 'closed');
r = await forge(asha, mohan, `/?task=${open.id}`, 'Start'); check('F07 uninvolved member cannot start', !task('Open for Tara').startedAt);
r = await forge(asha, mohan, `/?task=${open.id}`, 'Add step', { text: 'forged step' }); check('F08 uninvolved member cannot add steps', !task('Open for Tara').checklist.some((s) => s.text === 'forged step'));
r = await forge(asha, mohan, `/?task=${open.id}`, 'Mark done:'); check('F09 uninvolved member cannot tick steps', !task('Open for Tara').checklist[0].done);
r = await forge(asha, mohan, '/team', 'Add person', { name: 'Intruder', email: 'intruder@example.test', role: 'admin' }); check('F10 member cannot add people', !state().users.some((u) => u.name === 'Intruder'));
const mohanId = id('Mohan');
r = await forge(asha, mohan, '/team', `value="${mohanId}"`, {}); // first form for Mohan: his reset link
const mohanForms = [...(await asha.get('/team')).html.matchAll(/<form[^>]*>.*?<\/form>/gs)].map((m) => m[0]).filter((f) => f.includes(`value="${mohanId}"`));
for (const f of mohanForms) {
  const body = new FormData();
  for (const m of f.matchAll(/<input type="hidden" name="([^"]*)"(?: value="([^"]*)")?/g)) body.append(m[1], m[2] ?? '');
  await mohan.request('/team', { method: 'POST', body });
}
const m = state().users.find((u) => u.id === mohanId);
check('F11 member cannot make himself admin, deactivate or reset anyone', m.role === 'member' && m.active && !state().users.find((u) => u.name === 'Ravi Kumar').invite);
r = await forge(asha, mohan, '/?project=Haldiram', 'Save client', { rename: 'Hijacked', color: '3' }); check('F12 member cannot change a client he did not add', state().folders.some((f) => f.name === 'Haldiram') && r.html.includes('Only an admin or the person who added this client'));
r = await forge(asha, tara, `/?task=${closed.id}`, 'Save rating', { stars: '5' }); check('F13 the assignee cannot rate her own work', !task('Closed by Tara').rating);
const after = JSON.parse(JSON.stringify(state())); const b4 = JSON.parse(before);
check('F14 nothing changed after all forged requests', JSON.stringify(after.tasks) === JSON.stringify(b4.tasks) && JSON.stringify(after.folders) === JSON.stringify(b4.folders));
r = await forge(asha, mohan, `/?task=${open.id}`, 'Post comment', { text: 'Anyone may comment', back: '/\\evil.example/x' });
check('F15 a forged return address cannot send people off the site', r.url.origin === new URL(BASE).origin, r.url.href);
const signedOut = new Browser();
const anon = await forge(asha, signedOut, `/?task=${open.id}`, 'Post comment', { text: 'anonymous' });
check('F16 a signed-out visitor cannot post anything', !task('Open for Tara').comments?.some((c) => c.text === 'anonymous') && anon.url.pathname === '/login');

// --- Claude tokens
const secret = 'local-development-only';
const sign = (p) => { const body = Buffer.from(JSON.stringify(p)).toString('base64url'); return `${body}.${crypto.createHmac('sha256', secret).update(`claude:${body}`).digest('base64url')}`; };
const userOf = (name) => state().users.find((u) => u.name.startsWith(name));
const tokenFor = (name, extra = {}) => { const u = userOf(name); return sign({ k: 'at', u: u.id, sv: u.sv, cv: u.cv ?? 0, c: 'local', exp: Date.now() + 36e5, ...extra }); };
const mcp = async (token, name, args = {}) => {
  const res = await fetch(BASE + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
  if (res.status !== 200) return { status: res.status };
  const j = await res.json();
  return { status: 200, err: !!j.result?.isError, text: j.result?.content?.[0]?.text ?? '' };
};
const mt = tokenFor('Mohan');
r = await mcp(mt, 'close_task', { task_id: open.id, update: 'via Claude' }); check('C01 Mohan\'s Claude cannot close Tara\'s task', r.err && task('Open for Tara').status === 'open', JSON.stringify(r));
r = await mcp(mt, 'start_task', { task_id: open.id }); check('C02 ... nor start it', r.err && !task('Open for Tara').startedAt);
r = await mcp(mt, 'add_step', { task_id: open.id, text: 'claude step' }); check('C03 ... nor add a step', r.err);
r = await mcp(mt, 'tick_step', { task_id: open.id, step: 'Pull bills' }); check('C04 ... nor tick a step', r.err && !task('Open for Tara').checklist[0].done);
r = await mcp(mt, 'add_comment', { task_id: open.id, text: 'Comment via Claude' }); check('C05 ... but may comment, like in the app', !r.err);
r = await mcp(tokenFor('Mohan', { exp: Date.now() - 1000 }), 'list_tasks'); check('C06 an expired token is refused', r.status === 401);
const [body, sig] = mt.split('.');
const forgedBody = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url')), u: userOf('Asha').id })).toString('base64url');
r = await mcp(`${forgedBody}.${sig}`, 'list_tasks'); check('C07 a token edited to be someone else is refused', r.status === 401);
r = await mcp(sign({ k: 'rt', u: userOf('Mohan').id, sv: userOf('Mohan').sv, cv: 0, c: 'local', exp: Date.now() + 36e5 }), 'list_tasks'); check('C08 a refresh token cannot be used as an access token', r.status === 401);
r = await mcp(sign({ k: 'code', u: userOf('Mohan').id, sv: userOf('Mohan').sv, cv: 0, c: 'local', exp: Date.now() + 36e5 }), 'list_tasks'); check('C09 a sign-in code cannot be used as an access token', r.status === 401);
r = await mcp('not-a-token', 'list_tasks'); check('C10 rubbish is refused', r.status === 401);
const teamOp = async (userId, op) => {
  const f = [...(await asha.get('/team')).html.matchAll(/<form[^>]*>.*?<\/form>/gs)].map((x) => x[0]).find((x) => x.includes(`value="${userId}"`) && x.includes(`value="${op}"`));
  const body = new FormData();
  for (const m of f.matchAll(/<input type="hidden" name="([^"]*)"(?: value="([^"]*)")?/g)) body.append(m[1], m[2] ?? '');
  return asha.request('/team', { method: 'POST', body });
};
await teamOp(mohanId, 'deactivate');
await wait(11000);
r = await mcp(mt, 'list_tasks'); check('C11 a deactivated person\'s Claude is refused', r.status === 401, JSON.stringify(r));
await teamOp(mohanId, 'activate');

// --- script and HTML typed everywhere
const evil = `<script>alert(1)</script><img src=x onerror=alert(2)>"'&`;
await asha.submit('/', 'Add client', { name: `Client ${evil}`.slice(0, 60), color: '1' });
await assign(asha, { title: `Title ${evil}`, assigneeId: id('Ravi'), project: `Client ${evil}`.slice(0, 60) });
const xt = state().tasks.find((t) => t.title.startsWith('Title <script>'));
await ravi.submit(`/?task=${xt.id}`, 'Post comment', { text: `Comment ${evil}` });
await ravi.submit(`/?task=${xt.id}`, 'Send message', { toId: id('Asha'), text: `Message ${evil}` });
await asha.submit('/', 'Add client', { name: `Co ${evil}`.slice(0, 60), color: '1', different: 'on' });
await wait(1500);
const pages = await Promise.all(['/?layout=list', '/?layout=board', `/?task=${xt.id}`, '/messages', '/activity', '/?view=closed'].map((p) => raw(asha, p)));
const injected = pages.some((h) => /<script>alert\(1\)|<img src=x onerror/i.test(h));
check('X01 script and HTML in titles, comments, client names and messages show as text', !injected && pages[0].includes('&lt;script&gt;alert(1)'));
const ev = state().folders.find((f) => f.name.startsWith('Co <script>'));
const svg = ev?.logo ? await raw(asha, `/api/logo/${ev.id}?v=${ev.logo}`) : '';
check('X02 a made logo for such a client name contains no script', !!svg && !/<script|onerror/i.test(svg), svg.slice(0, 200));
const lr = await fetch(new URL(`/api/logo/${ev.id}?v=${ev.logo}`, BASE), { headers: { cookie: [...asha.jar].map(([k, v]) => `${k}=${v}`).join('; ') } });
check('X03 logos are served with a policy that blocks scripts', /default-src 'none'/.test(lr.headers.get('content-security-policy') ?? '') && lr.headers.get('x-content-type-options') === 'nosniff');
const mcpText = (await mcp(tokenFor('Asha'), 'get_task', { task_id: xt.id })).text;
check('X04 Claude receives the title as plain text', mcpText.includes('Title <script>alert(1)</script>'));
for (const f of ['=HYPERLINK("http://evil","x")', '+1+1', '-2+3', '@SUM(A1)']) await assign(asha, { title: `${f} csv`, assigneeId: id('Ravi') });
const csv = await raw(asha, '/api/export');
check('X05 the spreadsheet download cannot carry formulas', ['=HYPERLINK', '+1+1', '-2+3', '@SUM'].every((f) => csv.includes(`'${f}`) || csv.includes(`"'${f}`)) && !/(^|,)=HYPERLINK/m.test(csv));

// --- signing in
const intruder = new Browser();
for (let i = 0; i < 8; i++) await intruder.submit('/login', 'Sign in', { email: 'ravi@example.test', password: `wrong-${i}` });
r = await intruder.submit('/login', 'Sign in', { email: 'ravi@example.test', password: passes.ravi });
check('L01 after 8 wrong passwords the account waits 15 minutes, even for the right one', r.html.includes('Too many wrong attempts') && !intruder.jar.has('jw_session'));
r = await new Browser().submit('/login', 'Sign in', { email: 'tara@example.test', password: passes.tara });
check('L02 the lockout is per person: others still sign in', r.url.pathname === '/');
const s = state();
s.users.push({ id: 'olduser00001', name: 'Late Joiner', email: 'late@example.test', role: 'member', active: true, pass: null, sv: 1, invite: 'expired-link-token-abc', inviteExp: Date.now() - 1000, fails: 0, lockUntil: 0, createdAt: Date.now() });
save(s);
await wait(11000);
r = await new Browser().get('/invite/expired-link-token-abc');
check('L03 an expired sign-in link does not work', r.html.includes('This link no longer'));
await asha.submit('/team', 'Create new sign-in link', {});
const late = state().users.find((u) => u.email === 'late@example.test');
const fresh = new Browser(), lp = pw();
await fresh.submit(`/invite/${late.invite}`, 'Save password', { password: lp, confirm: lp });
r = await new Browser().get(`/invite/${late.invite}`);
check('L04 a sign-in link works once only', fresh.jar.has('jw_session') && r.html.includes('This link no longer'));
const hop = new Browser();
r = await hop.submit('/login?next=https://evil.example/', 'Sign in', { email: 'tara@example.test', password: passes.tara, next: 'https://evil.example/' });
check('L05 sign-in never sends people off the site', r.url.origin === new URL(BASE).origin && r.url.pathname === '/', r.url.href);
done();
