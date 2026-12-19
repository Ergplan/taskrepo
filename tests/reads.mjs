// Counts storage round trips per click (localhost only).
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Browser } from './lib.mjs';
const log = () => readFileSync('/tmp/next.log', 'utf8').split('\n').filter((l) => l.startsWith('store ')).length;
const pw = randomBytes(12).toString('base64url');
const b = new Browser();
await b.submit('/setup', 'Create admin account', { code: process.env.SETUP_CODE, name: 'Asha Admin', email: 'asha@example.test', password: pw, confirm: pw });
const step = async (label, run) => { const before = log(); const t = Date.now(); await run(); console.log(`${label}: ${log() - before} storage calls, ${Date.now() - t} ms`); };
const id = (await b.get('/')).html.match(/<option value="([0-9a-f]{12})">Asha Admin/)[1];
await step('assign a task (click + page shown)', () => b.submit('/', 'Assign task', { title: 'Speed check', details: '', assigneeId: id, priority: 'normal', due: '', project: 'Celebrations' }));
await step('open Mine tab', () => b.get('/?view=mine'));
await step('open Team page', () => b.get('/team'));
await step('close task (click + page shown)', () => b.submit('/', 'Close task', { update: 'done here' }));
await new Promise((r) => setTimeout(r, 4500));
await step('open tasks after 5 s idle', () => b.get('/'));
process.exit(0);
