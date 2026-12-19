// Checks folders, the finish-line track, ratings and shout-outs on a local copy (generated test accounts only).
import { randomBytes } from 'node:crypto';
import { Browser, check, done } from './lib.mjs';

const pw = () => randomBytes(12).toString('base64url');
const day = (n) => new Date(Date.now() + n * 864e5 + 5.5 * 36e5).toISOString().slice(0, 10);
const asha = new Browser(), ravi = new Browser(), tara = new Browser();
const ashaPw = pw(), raviPw = pw(), taraPw = pw();
await asha.submit('/setup', 'Create admin account', { code: process.env.SETUP_CODE, name: 'Asha Admin', email: 'asha@example.test', password: ashaPw, confirm: ashaPw });
await asha.submit('/team', 'Add person', { name: 'Ravi Member', email: 'ravi@example.test', role: 'member' });
let r = await asha.submit('/team', 'Add person', { name: 'Tara Third', email: 'tara@example.test', role: 'admin' });
const links = [...r.html.matchAll(/value="[^"]*(\/invite\/[A-Za-z0-9_-]+)"/g)].map((m) => m[1]);
await ravi.submit(links[0], 'Save password and sign in', { password: raviPw, confirm: raviPw });
await tara.submit(links[1], 'Save password and sign in', { password: taraPw, confirm: taraPw });
r = await asha.get('/');
const idOf = (name) => r.html.match(new RegExp(`<option value="([0-9a-f]{12})">${name}`))[1];
const ashaId = idOf('Asha Admin'), raviId = idOf('Ravi Member');
// A new task needs a client; these use Haldiram (added below) unless they name another.
const assign = (who, fields) => who.submit('/', 'Assign task', { details: '', assigneeId: raviId, priority: 'normal', due: '', project: 'Haldiram', ...fields });
const taskId = async (who, title) => (await who.get(`/?view=${title.startsWith('!') ? 'closed' : 'open'}&q=${encodeURIComponent(title.replace('!', ''))}`)).html.match(/name="id" value="([0-9a-f]{12})"/)[1];
const itemOf = (html, title) => html.split(/<li id="t-/).find((part) => part.includes(`>${title}</a></h2>`)) ?? '';
// Sends the form that `owner` can see as if `as` had pressed it: the server has to refuse on its own.
async function forge(owner, as, path, marker, fields) {
  const page = await owner.get(path);
  const form = [...page.html.matchAll(/<form[^>]*>.*?<\/form>/gs)].map((m) => m[0]).find((f) => f.includes(marker));
  const body = new FormData();
  for (const m of form.matchAll(/<input type="hidden" name="([^"]*)"(?: value="([^"]*)")?/g)) body.append(m[1], m[2] ?? '');
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  return as.request('/', { method: 'POST', body });
}

r = await asha.get('/login');
check('L01 a new visitor gets the Glass look', (await new Browser().get('/login')).html.includes('data-theme="glass"'));
check('L02 there is no look switch any more', !r.html.includes('aria-label="Look"'));

// Folders
for (const name of ['Haldiram', 'BRPL']) await asha.submit('/', 'Add client', { name, color: '0' });
await assign(asha, { title: 'Haldiram bill check', project: 'Haldiram', due: day(5) });
await assign(asha, { title: 'BRPL note', project: 'BRPL', due: day(-2) });
// New tasks need a client, but older ones without one still sit in General: clearing the client when editing makes one.
await assign(asha, { title: 'Loose task' });
await asha.submit(`/?task=${await taskId(asha, 'Loose task')}`, 'Save changes', { title: 'Loose task', details: '', assigneeId: raviId, priority: 'normal', due: '', project: '', repeat: '' });
await assign(asha, { title: 'Order the annual day cake', project: 'Celebrations', due: day(9) });
r = await ravi.get('/?layout=board');
const noteOf = (html, title) => html.slice(html.lastIndexOf('<li', html.indexOf(`>${title}</a>`)), html.indexOf('</li>', html.indexOf(`>${title}</a>`)));
check('B01 each sticky note on the board shows who assigned it', noteOf(r.html, 'Haldiram bill check').includes('Assigned by <!-- -->Asha') || noteOf(r.html, 'Haldiram bill check').includes('Assigned by Asha'), noteOf(r.html, 'Haldiram bill check').slice(-300));
r = await ravi.get('/');
const shelf = r.html.match(/<nav class="shelf".*?<\/nav>/s)?.[0] ?? '';
check('F01 every project is a folder tab, with All folders, Celebrations and General', ['All folders', 'Haldiram', 'BRPL', 'Celebrations', 'General'].every((name) => shelf.includes(`<b>${name}</b>`)), shelf.slice(0, 300));
check('F02 a folder tab shows its open and late counts', /<b>BRPL<\/b><small>1 open, 1 late<\/small>/.test(shelf) && /<b>All folders<\/b><small>4 open, 1 late<\/small>/.test(shelf), shelf.match(/<b>BRPL.*?<\/small>/)?.[0]);
r = await ravi.get('/?project=Haldiram');
check('F03 opening a folder lists only its tasks', r.html.includes('>Haldiram bill check</a></h2>') && !r.html.includes('>BRPL note</a></h2>') && r.html.includes('On-time finishes, Haldiram'));
r = await ravi.get('/?project=-');
check('F04 General holds the tasks with no project', r.html.includes('>Loose task</a></h2>') && !r.html.includes('>Haldiram bill check</a></h2>'));
r = await ravi.get('/');
check('F05 a celebration task is marked and listed first', itemOf(r.html, 'Order the annual day cake').includes('>Celebration</span>') && r.html.indexOf('>Order the annual day cake</a></h2>') < r.html.indexOf('>BRPL note</a></h2>'));

// Finish-line track
check('T01 a task with days left says how far the finish line is', itemOf(r.html, 'Haldiram bill check').includes('5 days to the finish line'));
check('T02 an overdue task is past the finish line', itemOf(r.html, 'BRPL note').includes('2 days past the finish line') && itemOf(r.html, 'BRPL note').includes('track bad'));
check('T03 a task with no due date has no finish line', itemOf(r.html, 'Loose task').includes('no finish line set'));

// Folder settings
r = await ravi.get('/?project=Haldiram');
check('S01 a member sees no folder settings', !r.html.includes('Save client'));
r = await forge(asha, ravi, '/?project=Haldiram', 'Save client', { color: '2' });
check('S02 a member cannot change a folder even with a forged request', r.html.includes('Only an admin or the person who added this client can change it.'));
const tiny = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
r = await asha.submit('/?project=Haldiram', 'Save client', { color: '2', logo: new Blob([tiny], { type: 'image/png' }) });
const tabOf = (html, name) => (html.match(/<nav class="shelf".*?<\/nav>/s)?.[0] ?? '').split('<a ').find((a) => a.includes(`>${name}<`)) ?? '';
const logo = tabOf(r.html, 'Haldiram').match(/src="(\/api\/logo\/[0-9a-f]{12}\?v=\d+)"/)?.[1];
check('S03 an admin uploads a client logo and it shows on the folder tab', r.html.includes('Folder saved.') && !!logo, r.html.match(/class="notice[^<]*<\/p>|notice.*?<\/p>/)?.[0]);
const signedIn = await fetch(new URL(logo ?? '/x', process.env.BASE), { headers: { cookie: [...ravi.jar].map(([k, v]) => `${k}=${v}`).join('; ') } });
check('S04 the logo is served to signed-in people as an image', signedIn.status === 200 && signedIn.headers.get('content-type') === 'image/png' && Buffer.from(await signedIn.arrayBuffer()).equals(tiny));
check('S05 the logo is not served to someone who is signed out', (await fetch(new URL(logo ?? '/x', process.env.BASE))).status === 401);
r = await asha.submit('/?project=Haldiram', 'Save client', { color: '2', logo: new Blob(['<svg onload=alert(1)>'], { type: 'image/png' }) });
check('S06 a file that is not a real PNG, JPG or WebP is refused', r.html.includes('Use a PNG, JPG or WebP image'));
r = await asha.submit('/?project=Haldiram', 'Save client', { color: '2', logo: new Blob([Buffer.concat([tiny, Buffer.alloc(320000)])], { type: 'image/png' }) });
check('S07 a logo over 300 KB is refused', r.html.includes('under 300 KB'));
r = await asha.submit('/?project=Haldiram', 'Save client', { color: '4', drop: 'on' });
check('S08 a logo can be removed', r.html.includes('Folder saved.') && !tabOf(r.html, 'Haldiram').includes('api/logo') && tabOf(r.html, 'Haldiram').length > 0);
await asha.get('/'); await new Promise((ok) => setTimeout(ok, 1500)); r = await asha.get('/?project=Haldiram');
check('S08b a removed logo is not made again by itself', !tabOf(r.html, 'Haldiram').includes('api/logo'));
check('S08c clients with no logo get one made for them', tabOf(r.html, 'BRPL').includes('api/logo'), tabOf(r.html, 'BRPL').slice(0, 200));
await asha.submit('/?project=BRPL', 'Save client', { color: '1', party: 'on' });
r = await ravi.get('/');
check('S09 any folder can be made a celebration folder', itemOf(r.html, 'BRPL note').includes('>Celebration</span>'));

// Ratings
const bill = await taskId(asha, 'Haldiram bill check');
await ravi.submit(`/?task=${bill}`, 'Close task', { update: 'Checked all twelve bills, two errors found.' });
r = await asha.get(`/?task=${bill}`);
check('R01 the assigner can rate a closed task', r.html.includes('Rate this work') && r.html.includes('Save rating'));
check('R02 the person who did the work cannot rate it', !(await ravi.get(`/?task=${bill}`)).html.includes('Save rating'));
check('R03 another admin who did not assign it cannot rate it', !(await tara.get(`/?task=${bill}`)).html.includes('Save rating'));
r = await forge(asha, ravi, `/?task=${bill}`, 'Save rating', { stars: '5', note: 'I am great' });
check('R04 a forged rating by the assignee is refused', r.html.includes('Only the person who assigned this task can rate it.'));
r = await forge(asha, tara, `/?task=${bill}`, 'Save rating', { stars: '1', note: '' });
check('R05 a forged rating by another admin is refused', r.html.includes('Only the person who assigned this task can rate it.'));
r = await asha.submit(`/?task=${bill}`, 'Save rating', { stars: '9', note: '' });
check('R06 a rating outside one to five stars is refused', r.html.includes('Choose one to five stars.'));
r = await asha.submit(`/?task=${bill}`, 'Save rating', { stars: '5', note: 'Found two billing errors <b>nobody</b> else saw.' });
check('R07 a rating is saved and shown on the task', r.html.includes('Rating saved.') && r.html.includes('aria-label="5 out of 5 stars"') && r.html.includes('Found two billing errors &lt;b&gt;nobody&lt;/b&gt; else saw.'), r.html.match(/class="rating".*?<\/p>/s)?.[0]);
let wall = (await tara.get('/')).html.match(/<section class="glass shout".*?<\/section>/s)?.[0] ?? '';
check('R08 a rating alone is not a shout-out: the card says there are none yet', wall.includes('No shout-outs yet.') && !wall.includes('Haldiram bill check'), wall.slice(0, 200));
check('R09 the star board counts the stars', /<b>Ravi Member<\/b><span>5 stars in 30 days<\/span>/.test(wall), wall.match(/class="podium".*?<\/ol>/s)?.[0]);

// Shout-outs, admins only
const taraId = idOf('Tara Third');
await assign(ravi, { title: 'Tara report', assigneeId: taraId });
const report = await taskId(ravi, 'Tara report');
await tara.submit(`/?task=${report}`, 'Close task', { update: 'Report sent.' });
r = await ravi.get(`/?task=${report}`);
check('X01 a member who assigned a task can rate it but has no shout-out button', r.html.includes('Save rating') && !r.html.includes('Post shout-out') && !r.html.includes('Give a shout-out'));
check('X02 a member sees no shout-out button on their own finished work either', !(await ravi.get(`/?task=${bill}`)).html.includes('Post shout-out'));
r = await forge(asha, ravi, `/?task=${bill}`, 'Post shout-out', { id: report, note: 'Well done Tara' });
check('X03 a forged shout-out from a member is refused', r.html.includes('Only an admin can give a shout-out.'));
r = await tara.get(`/?task=${bill}`);
check('X04 an admin who did not assign the task can give a shout-out', r.html.includes('Give a shout-out') && r.html.includes('Post shout-out'));
r = await tara.submit(`/?task=${bill}`, 'Post shout-out', { note: 'Two billing errors caught before the client saw them.' });
check('X05 the shout-out is saved and shown on the task', r.html.includes('Shout-out posted for the whole team.') && /<b>Shout-out<\/b> from you<q>Two billing errors caught/.test(r.html), r.html.match(/class="rating"><b>.*?<\/p>/s)?.[0]);
wall = (await ravi.get('/')).html.match(/<section class="glass shout".*?<\/section>/s)?.[0] ?? '';
check('X06 everyone sees it on the Shout-outs card, with who it is for, the task, the stars and who gave it', wall.includes('<b>Ravi Member</b>') && wall.includes('Haldiram bill check') && wall.includes('From Tara Third') && wall.includes('5 out of 5 stars') && !wall.includes('No shout-outs yet.'), wall.slice(0, 300));
check('X07 an admin cannot give a shout-out for their own work', !(await tara.get(`/?task=${report}`)).html.includes('Post shout-out') && (await forge(tara, tara, `/?task=${bill}`, 'Post shout-out', { id: report, note: 'Me' })).html.includes('You cannot give yourself a shout-out.'));
await asha.submit(`/?task=${report}`, 'Post shout-out', { note: 'Clear report, on time.' });
wall = (await ravi.get('/')).html.match(/<section class="glass shout".*?<\/section>/s)?.[0] ?? '';
check('X08 a shout-out needs no rating, and the newest comes first', wall.indexOf('Tara report') > 0 && wall.indexOf('Tara report') < wall.indexOf('Haldiram bill check'));
r = await asha.submit(`/?task=${report}`, 'Post shout-out', { note: '' });
check('X09 an admin can take a shout-out back', r.html.includes('Shout-out removed.') && !((await ravi.get('/')).html.match(/<section class="glass shout".*?<\/section>/s)?.[0] ?? '').includes('Tara report'));
r = await tara.get('/?view=closed');
check('R10 a finished task shows it crossed the finish line on time', itemOf(r.html, 'Haldiram bill check').includes('Crossed the finish line on time'));
const brpl = await taskId(asha, 'BRPL note');
r = await forge(asha, asha, `/?task=${bill}`, 'Save rating', { id: brpl, stars: '4', note: '' });
check('R11 an open task cannot be rated', r.html.includes('Rate the work once the task is closed.'));
r = await forge(tara, tara, `/?task=${bill}`, 'Post shout-out', { id: brpl, note: 'Early praise' });
check('X10 an open task cannot get a shout-out', r.html.includes('Give a shout-out once the task is closed.'));
await ravi.submit(`/?task=${brpl}`, 'Close task', { update: 'Sent, two days late.' });
await asha.submit(`/?task=${brpl}`, 'Save rating', { stars: '3', note: 'Late, but complete.' });
r = await tara.get('/');
check('R12 a rating with a comment shows on the task and stays off the Shout-outs card', (await tara.get(`/?task=${brpl}`)).html.includes('aria-label="3 out of 5 stars"') && !(r.html.match(/<section class="glass shout".*?<\/section>/s)?.[0] ?? '').includes('BRPL note'));
check('R13 a task finished late says so', (await tara.get(`/?task=${brpl}`)).html.includes('Crossed the finish line 2 days late'));
await asha.submit(`/?task=${bill}`, 'Reopen', {});
r = await tara.get('/');
check('R14 reopening a task takes its shout-out down', !(r.html.match(/<section class="glass shout".*?<\/section>/s)?.[0] ?? '').includes('Haldiram bill check'));
await ravi.submit(`/?task=${bill}`, 'Close task', { update: 'Closed again after the recheck.' });
r = await asha.get(`/?task=${bill}`);
check('R15 a task closed again waits for a fresh rating and a fresh shout-out', r.html.includes('Rate this work') && r.html.includes('Give a shout-out') && !r.html.includes('class="rating"'));
await assign(asha, { title: 'Note to self', assigneeId: ashaId });
const self = await taskId(asha, 'Note to self');
await asha.submit(`/?task=${self}`, 'Close task', { update: 'Done it myself.' });
check('R16 nobody rates a task they assigned to themselves', !(await asha.get(`/?task=${self}`)).html.includes('Save rating'));
r = await forge(asha, asha, `/?task=${bill}`, 'Save rating', { id: self, stars: '5', note: '' });
check('R17 a forged self-rating is refused', r.html.includes('You cannot rate your own work.'));
done();
