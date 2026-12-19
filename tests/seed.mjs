// Fills a local copy with sample tasks for speed checks. Localhost only; test values are generated here.
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { Browser } from './lib.mjs';

const count = Number(process.env.COUNT ?? 80);
const password = randomBytes(12).toString('base64url');
const admin = new Browser();
await admin.submit('/setup', 'Create admin account', { code: process.env.SETUP_CODE, name: 'Asha Verma', email: 'asha@example.test', password, confirm: password });
for (const name of ['Ravi Kumar', 'Tara Singh', 'Imran Khan', 'Neha Joshi']) {
  await admin.submit('/team', 'Add person', { name, email: `${name.split(' ')[0].toLowerCase()}@example.test`, role: 'member' });
}
const page = await admin.get('/');
const ids = [...page.html.matchAll(/<option value="([0-9a-f]{12})"/g)].map((m) => m[1]);
const people = [...new Set(ids)];
const day = (n) => new Date(Date.now() + n * 864e5 + 5.5 * 36e5).toISOString().slice(0, 10);
const projects = ['Haldiram', 'BRPL', 'Moon Beverages', 'SAEL', 'internal'];
for (const [i, name] of projects.entries()) await admin.submit('/', 'Add client', { name, color: String(i % 6) });
for (let i = 0; i < count; i++) {
  await admin.submit('/', 'Assign task', {
    title: `Sample task ${i + 1}: prepare the monthly open access savings note`,
    details: i % 2 ? 'Pull the bills, check the banking units and share the draft with the plant team before the review call.' : '',
    assigneeId: people[i % people.length], priority: ['normal', 'high', 'low'][i % 3], due: i % 4 ? day((i % 9) - 3) : '', project: projects[i % projects.length],
  });
}

// Finish some tasks, rate a few, and dress two folders, so the folders, tracks and shout-outs have something to show.
import { deflateSync, crc32 } from 'node:zlib';
function png(r, g, b) {
  const size = 64, row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 3).map((_, i) => [r, g, b][i % 3])]);
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array(size).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}
if (!process.env.PLAIN) {
  for (const [title, who] of [['Book the hall and caterer for the annual day', 1], ['Order the cake for the Friday birthday', 2]]) {
    await admin.submit('/', 'Assign task', { title, details: '', assigneeId: people[who], priority: 'normal', due: day(4), project: 'Celebrations' });
  }
  const list = await admin.get('/?view=given');
  const ids = [...new Set([...list.html.matchAll(/name="id" value="([0-9a-f]{12})"/g)].map((m) => m[1]))].slice(0, 60);
  const notes = ['Clean numbers and sent a day early.', 'The client replied within the hour. Great follow-up.', '', 'Sharp summary, nothing to correct.', 'Thank you for staying late on this one.'];
  let done = 0;
  for (const id of ids.filter((_, i) => i % 3 === 0).slice(0, 18)) {
    await admin.submit(`/?task=${id}`, 'Close task', { update: 'Done and shared with the plant team.' });
    if (done++ % 4 !== 3) await admin.submit(`/?task=${id}`, 'Save rating', { stars: String(5 - (done % 3)), note: notes[done % notes.length] }).catch(() => {});
    if (done % 3 === 0) await admin.submit(`/?task=${id}`, 'Post shout-out', { note: notes[done % notes.length] || 'Great work on this one.' }).catch(() => {});
  }
  const open = await admin.get('/?view=given');
  const openIds = [...new Set([...open.html.matchAll(/name="id" value="([0-9a-f]{12})"/g)].map((m) => m[1]))];
  for (const [i, id] of openIds.slice(0, 14).entries()) {
    if (i % 2 === 0) await admin.submit(`/?task=${id}`, 'Mark not started|Start'.split('|')[1] === 'Start' ? '>Start<' : '', {}).catch(() => {});
    if (i % 3 === 0) for (const step of ['Pull the bills', 'Check the banking units', 'Send the draft']) await admin.submit(`/?task=${id}`, 'Add step', { text: step }).catch(() => {});
    if (i % 4 === 1) await admin.submit(`/?task=${id}`, 'Post comment', { text: 'Plant team shared the October data, using that.' }).catch(() => {});
  }
  await admin.submit('/?project=Haldiram', 'Save client', { color: '1', logo: new Blob([png(200, 30, 45)], { type: 'image/png' }) });
  await admin.submit('/?project=BRPL', 'Save client', { color: '3' });
}
writeFileSync('/tmp/seed.json', JSON.stringify({ email: 'asha@example.test', password }));
console.log('seeded', count, 'tasks for', people.length, 'people');
