// Claude connector end to end on a local copy: register, consent, token with PKCE, MCP tools, refresh, disconnect, refusals.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { Browser, check, done } from './lib.mjs';
const base = process.env.BASE;
const who = JSON.parse(fs.readFileSync('/tmp/seed.json', 'utf8'));
const asha = new Browser();
await asha.submit('/login', 'Sign in', { email: who.email, password: who.password });
const cookie = () => [...asha.jar].map(([k, v]) => `${k}=${v}`).join('; ');

let r = await fetch(base + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
check('C01 MCP without a token is refused with where to sign in', r.status === 401 && /resource_metadata=".*oauth-protected-resource/.test(r.headers.get('www-authenticate') ?? ''));
r = await fetch(base + '/.well-known/oauth-authorization-server'); const meta = await r.json();
check('C02 server metadata lists PKCE S256 and registration', meta.code_challenge_methods_supported?.includes('S256') && !!meta.registration_endpoint);
r = await fetch(base + '/.well-known/oauth-protected-resource/mcp'); check('C03 resource metadata answers', r.status === 200);

const cb = 'https://claude.ai/api/mcp/auth_callback';
r = await fetch(base + '/oauth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ redirect_uris: [cb], client_name: 'Claude' }) });
const client = await r.json(); check('C04 Claude registers as a client', r.status === 201 || (r.status === 200 && !!client.client_id), JSON.stringify(client));
r = await fetch(base + '/oauth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ redirect_uris: ['https://evil.example/cb'] }) });
check('C05 a foreign redirect address is refused', r.status >= 400);

const verifier = crypto.randomBytes(32).toString('base64url');
const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
const q = new URLSearchParams({ response_type: 'code', client_id: client.client_id, redirect_uri: cb, state: 'st8', code_challenge: challenge, code_challenge_method: 'S256' });
const page = await asha.get('/oauth/authorize?' + q);
check('C06 consent page asks to allow', page.html.includes('Allow') && page.html.includes('Deny'));
const form = [...page.html.matchAll(/<form[^>]*>.*?<\/form>/gs)].map((m) => m[0]).find((f) => f.includes('Allow'));
const body = new FormData();
for (const m of form.matchAll(/<input type="hidden" name="([^"]*)"(?: value="([^"]*)")?/g)) body.append(m[1], m[2] ?? '');
r = await fetch(page.url, { method: 'POST', body, redirect: 'manual', headers: { cookie: cookie() } });
const loc = new URL(r.headers.get('location') ?? 'http://x/');
const code = loc.searchParams.get('code');
check('C07 Allow sends the user back to Claude with a code and the state', loc.origin + loc.pathname === cb && !!code && loc.searchParams.get('state') === 'st8', r.status + ' ' + loc);

const tok = (f) => fetch(base + '/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(f) });
r = await tok({ grant_type: 'authorization_code', code, redirect_uri: cb, client_id: client.client_id, code_verifier: 'wrong' + verifier });
check('C08 a wrong PKCE verifier is refused', r.status === 400);
r = await tok({ grant_type: 'authorization_code', code, redirect_uri: cb, client_id: client.client_id, code_verifier: verifier });
const t = await r.json(); check('C09 the right verifier gets tokens', !!t.access_token && !!t.refresh_token, JSON.stringify(t));

let n = 0;
const call = async (method, params, token = t.access_token) => { const res = await fetch(base + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + token }, body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method, params }) }); return { status: res.status, json: res.status === 200 ? await res.json() : null }; };
r = await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
check('C10 initialize', r.json?.result?.serverInfo?.name);
r = await call('tools/list', {}); const names = r.json?.result?.tools?.map((x) => x.name) ?? [];
check('C11 the 13 task tools, the 10 proposal tools and the 6 project tools are listed', names.length === 29 && names.includes('get_project') && names.includes('create_proposal') && names.includes('rewrite_block') && names.includes('whats_new') && names.includes('create_task') && names.includes('edit_task') && names.includes('tag_people'), names.join(','));
const tool = async (name, args) => { const x = await call('tools/call', { name, arguments: args }); const res = x.json?.result; return { err: !!res?.isError, text: res?.content?.[0]?.text ?? '' }; };
let x = await tool('list_tasks', {}); check('C12 list_tasks reads the board', !x.err && x.text.includes('Sample task'), x.text.slice(0, 120));
x = await tool('list_people', {}); const people = x.text; check('C13 list_people', people.includes('Ravi Kumar'));
x = await tool('create_task', { title: 'Typo from Claude', client: 'Hladiram' });
check('C08b Claude cannot make a client by mistyping one', x.err && x.text.includes('is not a client yet'), x.text);
x = await tool('create_task', { title: 'Made from Claude', assignee: 'Ravi Kumar', due: '2026-12-20', client: 'haldiram' });
check('C14 create_task assigns from Claude, matching the client name whatever its case', !x.err && x.text.includes('Made from Claude') && x.text.includes('Client: Haldiram'), x.text.slice(0, 200));
const id = (x.text.match(/Task (\S+):/) ?? [])[1];
x = await tool('create_task', { title: '', assignee: 'Ravi Kumar' }); check('C15 a task with no title is refused', x.err);
x = await tool('add_comment', { task_id: id, text: 'Comment from Claude' }); check('C16 add_comment', !x.err, x.text);
x = await tool('add_step', { task_id: id, text: 'Pull the bills' }); check('C17 add_step', !x.err, x.text);
x = await tool('close_task', { task_id: id, update: 'Done from Claude' }); check('C18 close_task by the assigner', !x.err, x.text);
x = await tool('whats_new', {}); check('C18b whats_new gives a brief', !x.err && x.text.startsWith('Since') && x.text.includes('Whole team:'), x.text.slice(0, 200));
x = await tool('whats_new', {}); check('C18c a second check starts where the first ended', !x.err && x.text.includes('No changes for you.') && x.text.includes('Whole team: 0 tasks closed'), x.text.slice(0, 300));
x = await tool('whats_new', { since: '48' }); check('C18d whats_new can look further back', !x.err && !x.text.includes('Whole team: 0 tasks closed'), x.text.slice(0, 200));
r = await tok({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: client.client_id });
const t2 = await r.json(); check('C19 refresh gives a new access token', !!t2.access_token);
const acct = await asha.get('/account'); check('C19b Account shows Claude as connected', acct.html.includes('Disconnect Claude'), acct.html.match(/Not connected yet|last connected[^<]*/)?.[0]);
await asha.submit('/account', 'Disconnect', {});
r = await call('tools/list', {}, t2.access_token); check('C20 after Disconnect the token stops working', r.status === 401);
r = await tok({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: client.client_id }); check('C21 and the refresh token too', r.status === 400);
done();
