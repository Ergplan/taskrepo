// Local end-to-end check against http://localhost. Test values are generated here and never leave this machine.
import { randomBytes } from 'node:crypto';
import { Browser, check, done } from './lib.mjs';

const base = process.env.BASE;
const code = process.env.SETUP_CODE;
const pw = () => randomBytes(12).toString('base64url');

const health = await (await fetch(new URL('/api/health', base))).json();
check('health answers without touching storage', health.ok && health.stats.reads === 0, JSON.stringify(health));

const admin = new Browser(), member = new Browser(), third = new Browser();
const adminPw = pw(), memberPw = pw(), thirdPw = pw();

let r = await admin.get('/');
check('signed-out visitor lands on setup before any account exists', r.url.pathname === '/setup');
r = await admin.submit('/setup', 'Create admin account', { code: 'wrong', name: 'Asha Admin', email: 'asha@example.test', password: adminPw, confirm: adminPw });
check('wrong setup code is refused', r.html.includes('That setup code is not right.'));
r = await admin.submit('/setup', 'Create admin account', { code, name: 'Asha Admin', email: 'Asha@Example.test', password: adminPw, confirm: adminPw });
check('setup creates admin and signs in', r.url.pathname === '/' && r.html.includes('Asha, nothing is open on your plate.'), r.url.pathname);
r = await third.get('/setup');
check('setup page closes after first admin', r.url.pathname === '/login');

r = await admin.submit('/team', 'Add person', { name: 'Ravi Member', email: 'ravi@example.test', role: 'member' });
check('admin adds a member', r.html.includes('Added Ravi Member.'));
r = await admin.submit('/team', 'Add person', { name: 'Ravi Again', email: 'ravi@example.test', role: 'member' });
check('duplicate email refused', r.html.includes('already on the team'));
r = await admin.submit('/team', 'Add person', { name: 'Tara Third', email: 'tara@example.test', role: 'member' });
const links = [...r.html.matchAll(/value="[^"]*(\/invite\/[A-Za-z0-9_-]+)"/g)].map((m) => m[1]);
check('two sign-in links shown', links.length === 2, String(links.length));

r = await member.submit(links[0], 'Save password and sign in', { password: 'short', confirm: 'short' });
check('short password refused', r.html.includes('at least 6 characters'));
r = await member.submit(links[0], 'Save password and sign in', { password: memberPw, confirm: memberPw });
check('member accepts invite and is signed in', r.url.pathname === '/' && r.html.includes('Ravi, nothing is open'), r.url.pathname);
r = await third.get(links[0]);
check('used invite link stops working', r.html.includes('It has expired or was already used.'));
await third.submit(links[1], 'Save password and sign in', { password: thirdPw, confirm: thirdPw });
r = await member.get('/team');
check('member cannot open Team page', r.url.pathname === '/');

const adminId = r.html.match(/<option value="([0-9a-f]{12})">Asha Admin/)[1];
const yesterday = new Date(Date.now() - 864e5 + 5.5 * 36e5).toISOString().slice(0, 10);
r = await member.submit('/', 'Assign task', { title: 'Typo client', details: '', assigneeId: adminId, priority: 'normal', due: '', project: 'BRLP' });
check('a client that does not exist is refused, not created', r.html.includes('is not a client yet') && !r.html.includes('<b>BRLP</b>') && !r.html.includes('Typo client</a>'));
await admin.submit('/', 'Add client', { name: 'BRPL', color: '0' });
r = await member.get('/');
check('the client field is a required dropdown with the clients and + New client', /<select name="project" required=""[^>]*><option value=""[^>]*>Choose a client<\/option>/.test(r.html) && r.html.includes('>+ New client…</option>') && r.html.includes('<option value="BRPL">BRPL</option>') && !r.html.includes('list="projects"'), r.html.match(/<select name="project".{0,300}/s)?.[0]);
r = await member.submit('/', 'Assign task', { title: 'Send BRPL tariff note', details: 'Line one\nLine two <b>not bold</b>', assigneeId: adminId, priority: 'high', due: yesterday, project: 'BRPL' });
check('member assigns a task to admin', r.html.includes('Task assigned.') && r.html.includes('Send BRPL tariff note'));
check('details are escaped', !r.html.includes('<b>not bold</b>'));
r = await admin.get('/');
check('assignee sees it as overdue with headline', r.html.includes('you have 1 open task, 1 overdue.') && r.html.includes('Overdue by 1 day') && r.html.includes('High priority'), r.html.match(/<h1>.*?<\/h1>/s)?.[0]);
r = await third.get('/');
check('whole team sees the task, outsider gets no close button', r.html.includes('Send BRPL tariff note') && !r.html.includes('Close with update'));
r = await admin.submit('/', 'Close task', { update: ' ' });
check('closing without an update is refused', r.html.includes('Write a short update before closing'));
r = await admin.submit('/', 'Close task', { update: 'Note sent to BRPL, copy in shared drive.' });
check('closing with update works', r.html.includes('Task closed with your update.') && r.html.includes('nothing is open on your plate'));
r = await third.get('/?view=closed&project=BRPL');
check('closed view shows the closing update', r.html.includes('Note sent to BRPL, copy in shared drive.') && r.html.includes('Closing update'));
r = await member.submit('/?view=closed', 'Reopen', {});
check('assigner reopens; filters kept after action', r.html.includes('Task reopened.') && r.url.search.includes('view=closed'));
r = await member.submit('/', 'Save changes', { title: 'Send BRPL tariff note v2', details: '', assigneeId: adminId, priority: 'low', due: '', project: 'BRPL' });
check('assigner edits the task', r.html.includes('Task updated.') && r.html.includes('tariff note v2') && r.html.includes('Low priority') && r.html.includes('No due date'));

const taskId = (await member.get('/')).html.match(/name="taskId" value="([0-9a-f]{12})"/)?.[1];
check('ask-for-help form is on the task', !!taskId);
r = await member.submit('/', 'Open in WhatsApp', { toId: adminId, text: 'Which tariff order should I quote?' });
check('member asks the assignee for help in the app', r.html.includes('Message sent.'), r.html.match(/class="notice[^>]*>[^<]*/)?.[0]);
r = await admin.get('/messages');
check('recipient sees the unread message with its task', r.html.includes('1 unread message.') && r.html.includes('Which tariff order should I quote?') && r.html.includes(`/?task=${taskId}`) && r.html.includes('<b class="badge">1</b>'));
r = await admin.submit('/messages', 'Message to Ravi', { text: 'Use the latest one, link in the task.' });
check('recipient replies from Messages', r.url.pathname === '/messages' && r.html.includes('Use the latest one, link in the task.'));
r = await member.get('/messages');
check('reply arrives as unread for the asker', r.html.includes('1 unread message.') && r.html.includes('Use the latest one'));
r = await third.get('/messages');
check('a third person cannot see that conversation', !r.html.includes('Which tariff order') && r.html.includes('No unread messages.'));
r = await third.get(`/?task=${taskId}`);
check('task link opens that one task', r.html.includes('Showing one task.') && r.html.includes('tariff note v2'));
r = await member.submit('/account', 'Save number', { phone: '98765 43210' });
check('member saves a WhatsApp number', r.html.includes('WhatsApp number saved.') && r.html.includes('+919876543210'));
r = await member.submit('/account', 'Save number', { phone: '12345' });
check('bad WhatsApp number refused', r.html.includes('country code'));
r = await admin.get('/team');
check('admin sees the number on Team', r.html.includes('WhatsApp +919876543210'));

r = await third.get('/?q=tariff');
check('search finds the task; member sees no delete', r.html.includes('tariff note v2') && !r.html.includes('Delete task'));
r = await third.get('/?q=nothing-matches-this');
check('search hides non-matching tasks', !r.html.includes('tariff note v2') && r.html.includes('Nothing here with these filters.'));
r = await third.get('/?view=late');
check('overdue view is empty once the due date is cleared', r.html.includes('Nothing here with these filters.'));
r = await admin.submit('/', 'Delete task', {});
check('admin deletes the task', r.html.includes('Task deleted.') && !r.html.includes('tariff note v2'));
r = await third.get('/');
check('deleted task is gone for everyone', !r.html.includes('tariff note v2'));
const memberPw2 = pw();
r = await member.submit('/account', 'Change password', { current: 'wrong-current', password: memberPw2, confirm: memberPw2 });
check('password change needs the current password', r.html.includes('Your current password is not right.'));
r = await member.submit('/account', 'Change password', { current: memberPw, password: memberPw2, confirm: memberPw2 });
check('member changes own password and stays signed in', r.html.includes('Password changed.') && r.url.pathname === '/account');

await member.submit('/', 'Sign out', {});
r = await member.get('/');
check('sign out ends the session', r.url.pathname === '/login');
r = await member.submit('/login', 'Sign in', { email: 'ravi@example.test', password: memberPw });
check('old password refused after the change', r.html.includes('Email or password is incorrect.'));
r = await member.submit('/login', 'Sign in', { email: 'ravi@example.test', password: memberPw2 });
check('new password signs in', r.url.pathname === '/');
r = await admin.submit('/team', 'value="deactivate"', {});
check('admin deactivates a member', r.html.includes('Deactivated'));
r = await member.get('/');
check('deactivated member is signed out', r.url.pathname === '/login');
r = await member.submit('/login', 'Sign in', { email: 'ravi@example.test', password: memberPw2 });
check('deactivated member cannot sign in', r.html.includes('Email or password is incorrect.'));

done();
