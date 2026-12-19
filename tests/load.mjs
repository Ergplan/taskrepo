// Six people writing at once for a few minutes, spread over two server processes that share one data folder
// (as Vercel runs several copies against one store). Afterwards every write must be there and the data valid.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { Browser, check, done } from './lib.mjs';

const PORTS = (process.env.PORTS ?? '3111,3112').split(',');
const DATA = process.env.DATA_DIR;
const SECONDS = Number(process.env.SECONDS ?? 180);
const state = () => JSON.parse(fs.readFileSync(`${DATA}/state.json`, 'utf8'));
const pw = () => crypto.randomBytes(9).toString('base64url');
const at = (i) => { const b = new Browser(); b.base = `http://localhost:${PORTS[i % PORTS.length]}`; return b; };
// each browser talks to its own server: make every address absolute before lib.mjs resolves it
const origRequest = Browser.prototype.request;
Browser.prototype.request = function (path, init) { return origRequest.call(this, new URL(path, this.base).href, init); };

const people = [];
const admin = at(0);
const adminPw = pw();
await admin.submit('/setup', 'Create admin account', { code: process.env.SETUP_CODE, name: 'Asha Verma', email: 'asha@example.test', password: adminPw, confirm: adminPw });
people.push({ b: admin, name: 'Asha Verma', id: state().users[0].id });
for (const [i, name] of ['Ravi Kumar', 'Tara Singh', 'Imran Khan', 'Neha Joshi', 'Vikram Rao'].entries()) {
  await admin.submit('/team', 'Add person', { name, email: `${name.split(' ')[0].toLowerCase()}@example.test`, role: 'member' });
  const u = state().users.find((x) => x.name === name);
  const b = at(i + 1);
  const p = pw();
  await b.submit(`/invite/${u.invite}`, 'Save password', { password: p, confirm: p });
  people.push({ b, name, id: u.id });
}
check('L01 six people signed in across two servers', people.length === 6 && state().users.length === 6);

// each person adds one client of their own with a logo
const png = (r, g, b) => { // a tiny valid PNG, 1x1
  const raw = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  const idat = require_zlib().deflateSync(Buffer.from([0, r, g, b]));
  return Buffer.concat([raw, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
};
function crc32(buf) { let c, crc = 0xffffffff; for (const byte of buf) { c = (crc ^ byte) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return crc ^ 0xffffffff; }
import zlib from 'node:zlib';
function require_zlib() { return zlib; }

const expect = { tasks: new Set(), comments: new Set(), steps: new Set(), closed: new Set(), clients: new Set(), logos: new Set() };
let ops = 0, errors = 0;
const stop = Date.now() + SECONDS * 1000;
const pick = (a) => a[Math.floor(Math.random() * a.length)];

async function work(me, n) {
  const client = `Client ${n + 1}`;
  await me.b.submit('/', 'Add client', { name: client, color: String(n % 6), logo: new Blob([png(40 * n, 90, 160)], { type: 'image/png' }) });
  expect.clients.add(client); expect.logos.add(client);
  let k = 0;
  while (Date.now() < stop) {
    k++;
    const roll = Math.random();
    try {
      const mine = state().tasks.filter((t) => t.status === 'open' && (t.assigneeId === me.id || t.createdById === me.id));
      if (roll < 0.35 || !mine.length) {
        const title = `${me.name.split(' ')[0]} task ${k} ${crypto.randomBytes(3).toString('hex')}`;
        const to = pick(people).id;
        await me.b.submit(`/?project=${encodeURIComponent(client)}`, 'Assign task', { title, details: '', assigneeId: to, priority: 'normal', due: '2027-01-15', project: client, repeat: '' });
        expect.tasks.add(title);
      } else if (roll < 0.6) {
        const t = pick(state().tasks.filter((x) => x.status === 'open'));
        const text = `note ${crypto.randomBytes(4).toString('hex')} from ${me.name}`;
        await me.b.submit(`/?task=${t.id}`, 'Post comment', { text });
        expect.comments.add(text);
      } else if (roll < 0.8) {
        const t = pick(mine);
        const text = `step ${crypto.randomBytes(4).toString('hex')}`;
        await me.b.submit(`/?task=${t.id}`, 'Add step', { text });
        expect.steps.add(text);
      } else if (roll < 0.95) {
        const t = pick(mine);
        await me.b.submit(`/?task=${t.id}`, 'Close task', { update: `closed by ${me.name}` });
        expect.closed.add(t.id);
      } else {
        await me.b.submit(`/?project=${encodeURIComponent(client)}`, 'Save client', { color: String(k % 6), logo: new Blob([png(k % 255, 30, 90)], { type: 'image/png' }) });
      }
      ops++;
    } catch (e) {
      errors++;
      if (errors < 5) console.log('   op error:', String(e).slice(0, 200));
      await new Promise((ok) => setTimeout(ok, 500));
    }
  }
}

const t0 = Date.now();
await Promise.all(people.map((me, n) => work(me, n)));
const secs = (Date.now() - t0) / 1000;
console.log(`   ${ops} writes in ${secs.toFixed(0)} s by 6 people on ${PORTS.length} servers (${(ops / secs).toFixed(1)} a second), ${errors} errors`);

let s;
try { s = state(); } catch (e) { s = null; }
check('L02 the data file is valid after the run', !!s && Array.isArray(s.tasks) && Array.isArray(s.users));
const titles = new Set(s.tasks.map((t) => t.title));
const comments = new Set(s.tasks.flatMap((t) => (t.comments ?? []).map((c) => c.text)));
const steps = new Set(s.tasks.flatMap((t) => (t.checklist ?? []).map((c) => c.text)));
const lost = (want, have) => [...want].filter((x) => !have.has(x));
check('L03 every task created is there', !lost(expect.tasks, titles).length, lost(expect.tasks, titles).slice(0, 5));
check('L04 every comment is there', !lost(expect.comments, comments).length, lost(expect.comments, comments).slice(0, 5));
check('L05 every step is there', !lost(expect.steps, steps).length, lost(expect.steps, steps).slice(0, 5));
const closedNow = new Set(s.tasks.filter((t) => t.status === 'closed').map((t) => t.id));
check('L06 every close stuck', !lost(expect.closed, closedNow).length, lost(expect.closed, closedNow).slice(0, 5));
const folders = new Map(s.folders.map((f) => [f.name, f]));
check('L07 every client and its logo is there', [...expect.clients].every((c) => folders.get(c)?.logo > 0));
check('L08 no write failed', errors === 0, `${errors} errors`);
check('L09 ids are unique', new Set(s.tasks.map((t) => t.id)).size === s.tasks.length);
check('L10 no leftover lock or temporary files', !fs.readdirSync(DATA).some((f) => f.endsWith('.lock') || f.endsWith('.tmp')), fs.readdirSync(DATA));
done();
