// The data check and repair on a local copy: the same client spelled two ways, a task with no client whose title
// names one, a client with stray spaces. The mess is written straight into the local data file, as old data would be.
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { Browser, check, done } from './lib.mjs';

const pw = randomBytes(12).toString('base64url');
const asha = new Browser();
await asha.submit('/setup', 'Create admin account', { code: process.env.SETUP_CODE, name: 'Asha Admin', email: 'asha@example.test', password: pw, confirm: pw });
for (const name of ['Internal', 'Lumax', 'Moon Beverages']) await asha.submit('/', 'Add client', { name, color: '0' });
let r = await asha.get('/');
const ashaId = r.html.match(/<option value="([0-9a-f]{12})">Asha Admin/)[1];
const file = `${process.env.DATA_DIR}/state.json`;
const state = JSON.parse(readFileSync(file, 'utf8'));
const task = (id, title, project, extra = {}) => ({ id, title, details: '', assigneeId: ashaId, createdById: ashaId, priority: 'normal', project, due: '', status: 'open', createdAt: Date.now(), closedAt: 0, closedById: '', update: '', ...extra });
state.tasks.push(
  task('aaaaaaaaaaa1', 'Team lunch booking', 'internal'),
  task('aaaaaaaaaaa2', 'Office wifi', 'internal'),
  task('aaaaaaaaaaa3', 'Data collection from Lumax completed - conduct initial analysis', ''),
  task('aaaaaaaaaaa4', 'Call the bank', ''),
  task('aaaaaaaaaaa5', 'Moon savings note', 'Moon  Beverages'),
  task('aaaaaaaaaaa6', 'Spark Minda deck', 'Spark Minda', { tagIds: ['ffffffffffff'] }),
);
writeFileSync(file, JSON.stringify(state));
await new Promise((res) => setTimeout(res, 11000)); // the server's copy is used for 10 seconds before it checks the file again

r = await asha.get('/');
const sel1 = r.html.match(/<select name="project".*?<\/select>/s)?.[0] ?? r.html.match(/data-clients="[^"]*"/)?.[0] ?? '';
const pick = r.html.match(/<select name="project".*?<\/select>/s)?.[0] ?? '';
check('X01 the client dropdown shows Internal once, whatever the spelling on tasks', (pick.match(/>internal</gi) ?? []).length === 1, pick.slice(0, 300));
r = await asha.get('/clients');
const box = r.html.match(/<section class="glass datacheck">.*?<\/section>/s)?.[0] ?? '';
check('X02 an admin sees the data check with each problem', ['internal', 'Data collection from Lumax', 'Moon  Beverages', 'Spark Minda', 'Call the bank'].every((p) => box.includes(p)), box.slice(0, 900));
r = await asha.submit('/clients', 'Repair these', {});
check('X03 Repair these reports what it did and what is left', /repaired\. 1 still need/.test(r.html), (r.html.match(/class="notice[^>]*>[^<]*/) ?? [''])[0]);
const after = JSON.parse(readFileSync(file, 'utf8'));
const proj = (id) => after.tasks.find((t) => t.id === id).project;
check('X04 internal tasks now sit under Internal, and there is one Internal folder', proj('aaaaaaaaaaa1') === 'Internal' && proj('aaaaaaaaaaa2') === 'Internal' && after.folders.filter((f) => f.name.toLowerCase() === 'internal').length === 1);
check('X05 the no-client task naming Lumax went to Lumax; the other stays for a person to decide', proj('aaaaaaaaaaa3') === 'Lumax' && proj('aaaaaaaaaaa4') === '');
check('X06 the spaced spelling joined Moon Beverages', proj('aaaaaaaaaaa5') === 'Moon Beverages');
check('X07 a client living only on tasks got a folder; a tag for an unknown person was dropped', after.folders.some((f) => f.name === 'Spark Minda') && !after.tasks.find((t) => t.id === 'aaaaaaaaaaa6').tagIds);
r = await asha.get('/clients');
const left = r.html.match(/<section class="glass datacheck">.*?<\/section>/s)?.[0] ?? '';
check('X08 afterwards only the task needing a decision is listed, with no repair button', left.includes('Call the bank') && !left.includes('Repair these') && !left.includes('Internal'), left.slice(0, 400));

// Stopping it from happening again
r = await asha.get('/?task=aaaaaaaaaaa4');
const sel = r.html.match(/<select name="project" required[^>]*>.*?<\/select>/s)?.[0] ?? '';
check('X09 changing details of a task without a client asks for one', /<option value="" disabled=""[^>]*>Choose a client<\/option>/.test(sel), sel.slice(0, 200));
r = await asha.submit('/?task=aaaaaaaaaaa4', 'Save changes', { project: '' });
check('X10 saving it with no client is refused', r.html.includes('Choose the client for this task.'));
r = await asha.submit('/?task=aaaaaaaaaaa4', 'Save changes', { project: 'internal' });
check('X11 typing a client in other capitals saves the real spelling', JSON.parse(readFileSync(file, 'utf8')).tasks.find((t) => t.id === 'aaaaaaaaaaa4').project === 'Internal');
r = await asha.submit('/', 'Add client', { name: 'INTERNAL', color: '0' });
check('X12 a second client in other capitals cannot be added', r.html.includes('There is already a client called INTERNAL'));
r = await asha.get('/clients');
check('X13 once clean, no data check shows', !r.html.includes('datacheck'));
done();
