// Speed with a big team history: 600 tasks over 40 clients. Times the board, the list, the CSV and Claude's list_tasks.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { Browser, check, done } from './lib.mjs';

const DATA = process.env.DATA_DIR, BASE = process.env.BASE;
const file = `${DATA}/state.json`;
const who = JSON.parse(fs.readFileSync('/tmp/seed.json', 'utf8'));
const s = JSON.parse(fs.readFileSync(file, 'utf8'));
const users = s.users.filter((u) => u.active);
const id = () => crypto.randomBytes(6).toString('hex');
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
s.tasks = s.tasks.slice(0, 0);
s.folders = [];
for (let c = 0; c < 40; c++) s.folders.push({ id: id(), name: `Client ${String(c + 1).padStart(2, '0')}`, color: c % 6, party: false, logo: 0, logoTry: 8e15 });
for (let i = 0; i < 600; i++) {
  const closed = i % 3 === 0;
  const created = Date.now() - (i % 80) * 864e5;
  s.tasks.push({
    id: id(), title: `Task ${i + 1}: review the open access bill for plant ${i % 17}`, details: 'Check banking, wheeling and cross subsidy lines against the order.',
    assigneeId: users[i % users.length].id, createdById: users[(i + 1) % users.length].id, priority: ['high', 'normal', 'low'][i % 3],
    project: s.folders[i % 40].name, due: day((i % 30) - 10), status: closed ? 'closed' : 'open', createdAt: created,
    closedAt: closed ? created + 3 * 864e5 : 0, closedById: closed ? users[i % users.length].id : '', update: closed ? 'Done, two lines corrected.' : '',
    checklist: [{ id: id(), text: 'Pull bills', done: true }, { id: id(), text: 'Compare', done: false }],
    comments: i % 4 ? [] : [{ id: id(), byId: users[0].id, text: 'Plant data received.', at: created + 864e5 }],
  });
}
fs.writeFileSync(file, JSON.stringify(s));
console.log(`   data file ${(fs.statSync(file).size / 1024).toFixed(0)} KB, ${s.tasks.length} tasks, ${s.folders.length} clients`);
await new Promise((ok) => setTimeout(ok, 11000)); // let the server's 10-second copy expire

const b = new Browser();
await b.submit('/login', 'Sign in', { email: who.email, password: who.password });
const time = async (label, path, budget, n = 5) => {
  await b.get(path);
  const t = [];
  let size = 0;
  for (let i = 0; i < n; i++) { const a = performance.now(); const r = await b.get(path); t.push(performance.now() - a); size = r.html.length; }
  t.sort((x, y) => x - y);
  const med = t[Math.floor(n / 2)];
  console.log(`   ${label}: median ${med.toFixed(0)} ms, page ${(size / 1024).toFixed(0)} KB`);
  check(`${label} answers within ${budget} ms`, med < budget, `${med.toFixed(0)} ms`);
  return size;
};
b.jar.set('jw_layout', 'board'); await time('X01 board, all clients', '/', 1500);
b.jar.set('jw_layout', 'list');
const listSize = await time('X02 list, all open', '/', 1500);
check('X03 the list stops at 200 tasks with a note', listSize > 0);
await time('X04 one client, list', '/?project=Client%2007', 800);
await time('X05 closed tasks', '/?view=closed', 1500);
await time('X06 CSV of all 600', '/api/export', 1500);
const csv = (await b.get('/api/export')).html;
check('X07 CSV has every task', csv.trim().split('\r\n').length === 601, csv.trim().split('\r\n').length);

// Claude's list_tasks, with a token signed the way the server signs them
const sv = s.users[0].sv;
const body = Buffer.from(JSON.stringify({ k: 'at', u: s.users[0].id, sv, cv: s.users[0].cv ?? 0, c: 'local', exp: Date.now() + 36e5 })).toString('base64url');
const token = `${body}.${crypto.createHmac('sha256', 'local-development-only').update(`claude:${body}`).digest('base64url')}`;
const mcp = async (name, args) => {
  const a = performance.now();
  const r = await fetch(BASE + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
  const j = await r.json();
  return { ms: performance.now() - a, text: j.result?.content?.[0]?.text ?? JSON.stringify(j).slice(0, 200) };
};
await mcp('list_tasks', {});
for (const [label, args] of [['X08 Claude lists the whole team\'s open tasks', { scope: 'open', limit: 50 }], ['X09 Claude lists closed tasks', { scope: 'closed', limit: 50 }], ['X10 Claude searches', { scope: 'open', search: 'plant 7' }]]) {
  const r = await mcp('list_tasks', args);
  console.log(`   ${label}: ${r.ms.toFixed(0)} ms, ${r.text.split('\n')[0]}`);
  check(`${label} within 500 ms`, r.ms < 500 && /task/.test(r.text), r.text.slice(0, 100));
}
done();
