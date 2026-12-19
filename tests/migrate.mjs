// Checks that data saved by the first version (users.json + tasks.json) carries over to the single state document.
// Usage: node migrate.mjs seed <dataDir>   then start the app, then   node migrate.mjs check <dataDir>
import { randomBytes, scryptSync } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const [mode, dir] = process.argv.slice(2);
const secretFile = '/tmp/migrate-secret.txt';

if (mode === 'seed') {
  const password = randomBytes(12).toString('base64url');
  const salt = randomBytes(16).toString('hex');
  const user = { id: 'aaaaaaaaaaaa', name: 'Old Admin', email: 'old@example.test', role: 'admin', active: true, pass: `${salt}:${scryptSync(password, salt, 64).toString('hex')}`, sv: 1, invite: null, inviteExp: 0, fails: 0, lockUntil: 0, createdAt: Date.now() };
  const task = { id: 'bbbbbbbbbbbb', title: 'Task from the first version', details: '', assigneeId: user.id, createdById: user.id, priority: 'normal', project: 'legacy', due: '', status: 'open', createdAt: Date.now(), closedAt: 0, closedById: '', update: '' };
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/users.json`, JSON.stringify({ users: [user] }));
  writeFileSync(`${dir}/tasks.json`, JSON.stringify({ tasks: [task] }));
  writeFileSync(secretFile, password);
  console.log('seeded');
} else {
  const { Browser, check, done } = await import('./lib.mjs');
  const password = readFileSync(secretFile, 'utf8');
  const b = new Browser();
  let r = await b.get('/');
  check('old data is recognised: sign-in page, not setup', r.url.pathname === '/login');
  r = await b.submit('/login', 'Sign in', { email: 'old@example.test', password });
  check('old account signs in and sees the old task', r.url.pathname === '/' && r.html.includes('Task from the first version'), r.url.pathname);
  check('no state document before the first save', !existsSync(`${dir}/state.json`));
  r = await b.submit('/', 'Close task', { update: 'Closed after the upgrade.' });
  check('first save works', r.html.includes('Task closed with your update.'));
  const state = JSON.parse(readFileSync(`${dir}/state.json`, 'utf8'));
  check('state document holds the user and the task', state.users.length === 1 && state.tasks.length === 1 && state.tasks[0].status === 'closed' && Array.isArray(state.messages));
  check('first-version files are left in place', JSON.parse(readFileSync(`${dir}/tasks.json`, 'utf8')).tasks[0].status === 'open');
  done();
}
