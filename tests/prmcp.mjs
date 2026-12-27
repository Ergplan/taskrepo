// Proposals through the Claude connector, on a local copy: standard blocks only, standard fees, a block reworded for
// one client, and the checks that catch errors before a proposal goes out.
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
const fees = (text, n) => (text.split(`Block ${n}:`)[1] ?? '').split('\nBlock ')[0].match(/Fees \(standard[^\n]*\n((?:    .*\n?)+)/)?.[1] ?? '';
let x = await tool('proposal_templates', {});
const blank = [...x.text.matchAll(/^- \[([0-9a-z_-]+)\] (.+?)(?: \(.*?\))?\. Fees: .*no standard amount set yet/gm)].map((m) => m[2]);
x = await tool('create_proposal', { client: 'SAEL', letterhead: 'jouleWise', blocks: [blank[0]], to_address: 'New Delhi' });
check('P00 a block with no standard fee yet says so, and the checks stop Claude from making one up', blank.length > 0 && !x.err && x.text.includes('no standard amount set yet') && x.text.includes('there is no standard fee to use. Do not make one up'), x.text.split('Checks:')[1]?.slice(0, 300));
// From here the library has a standard amount on every block, as an admin would set in Proposals, Blocks.
{
  const fs2 = await import('node:fs'); const file = `${process.env.DATA_DIR}/proposals-lib.json`;
  const lib = JSON.parse(fs2.readFileSync(file, 'utf8'));
  for (const b of lib.blocks) for (const f of b.fees) if (f.kind === 'fixed' && !f.rate) f.rate = 150000;
  fs2.writeFileSync(file, JSON.stringify(lib));
}
x = await tool('proposal_templates', {});
const blocks = [...x.text.matchAll(/^- \[([0-9a-z_-]+)\] (.+?)(?: \(.*?\))?\. Fees: (.*)$/gm)].map((m) => ({ id: m[1], title: m[2], fees: m[3] }));
check('P01 the templates list both letterheads and the standard blocks with their fees', /JouleWise/i.test(x.text) && /Aayuda/.test(x.text) && blocks.length >= 8 && blocks.every((b) => b.fees), `${blocks.length} blocks`);
const one = await tool('proposal_templates', { block: blocks[0].id });
check('P02 one block can be read in full', !one.err && one.text.includes('What we do:') && one.text.includes('Standard fees:'), one.text.slice(0, 120));
x = await tool('create_proposal', { client: 'Hladiram', letterhead: 'jouleWise', blocks: [blocks[0].id] });
check('P03 a client that does not exist is refused', x.err && x.text.includes('is not a client yet'), x.text);
x = await tool('create_proposal', { client: 'Haldiram', letterhead: 'jouleWise', blocks: ['A block Claude made up'] });
check('P04 a block that is not in the library is refused', x.err && x.text.includes('No standard block'), x.text);
x = await tool('create_proposal', { client: 'Haldiram', letterhead: 'Some other company', blocks: [blocks[0].id] });
check('P05 a letterhead that is not ours is refused', x.err && x.text.includes('Say which letterhead'), x.text);
x = await tool('create_proposal', { client: 'haldiram', letterhead: 'jouleWise', blocks: [blocks[1].title, blocks[0].id] });
const pid = (x.text.match(/\(id ([0-9a-f]+)\)/) ?? [])[1];
check('P06 a draft is made from standard blocks, in the order asked, with a reference number', !x.err && !!pid && /Proposal \S+\/H\/\S+, version 1/.test(x.text) && x.text.indexOf(`Block 1: ${blocks[1].title}`) > 0 && x.text.includes(`Block 2: ${blocks[0].title}`), x.text.slice(0, 300));
check('P07 it carries the standard fees', blocks[1].fees.split('; ').every((f) => fees(x.text, 1).includes(f)), fees(x.text, 1) + ' vs ' + blocks[1].fees);
check('P08 the checks say what is missing before it can go out', x.text.includes('ERROR No addressee address'));
x = await tool('set_proposal_status', { proposal: pid, status: 'sent' });
check('P09 it cannot be marked sent while the checks show errors', x.err && x.text.includes('Not marked sent'), x.text);
x = await tool('edit_proposal_text', { proposal: pid, to_name: 'Mr A. Sharma, Haldiram Snacks Food Pvt Ltd', to_address: 'C-31, Sector 62, Noida 201301', intro: 'Thank you for the discussion on 18 December. Our offer for the Noida plants is set out below.' });
check('P10 the addressee and covering text are filled; the checks then show no errors', !x.err && x.text.includes('Checks: no errors.') && x.text.includes('C-31, Sector 62'), x.text.split('Checks:')[1]?.slice(0, 300));
const before = fees(x.text, 1);
x = await tool('rewrite_block', { proposal: pid, block: '1', does: ['Study the last 12 months of bills for the Noida plants.', 'Set out the open access options for each plant.'], receives: 'A short report for the Noida plants with the recommended option.', fees: [{ kind: 'fixed', description: 'Cheaper', qty: 1, rate: 1 }], payment: ['Pay whenever'] });
check('P11 a block is reworded for this client', !x.err && x.text.includes('Study the last 12 months of bills for the Noida plants.') && x.text.includes('wording tailored for this client'), x.text.slice(0, 200));
check('P12 its fees and payment terms stay standard, even when the request tries to change them', fees(x.text, 1) === before && !x.text.includes('Cheaper') && !x.text.includes('Pay whenever'), fees(x.text, 1));
const again = await tool('proposal_templates', { block: blocks[1].id });
check('P13 the standard library is untouched by the rewording', !again.text.includes('Noida plants'));
x = await tool('rewrite_block', { proposal: pid, block: blocks[0].title, receives: 'A report for BRPL and the the [plant name] team.' });
check('P14 the checks catch another client\'s name, a placeholder and a repeated word', ['mentions "BRPL", which is a different client', 'placeholder left in it ("[plant name]")', 'a word is repeated ("the the")'].every((e) => x.text.includes(e)), x.text.split('Checks:')[1]?.slice(0, 500));
x = await tool('reset_block', { proposal: pid, block: '2' });
check('P15 a block can be put back to standard, which clears those errors', !x.err && x.text.includes('Checks: no errors.') && !x.text.includes('BRPL'));
x = await tool('change_blocks', { proposal: pid, add: [blocks[2].id] });
check('P16 a standard block is added with its fees', !x.err && x.text.includes(`Block 3: ${blocks[2].title}`) && blocks[2].fees.split('; ').every((f) => fees(x.text, 3).includes(f)));
x = await tool('change_blocks', { proposal: pid, add: [blocks[2].id] });
check('P17 the same block is not added twice', x.err && x.text.includes('already in this proposal'), x.text);
x = await tool('change_blocks', { proposal: pid, remove: ['3'] });
check('P18 a block is removed', !x.err && !x.text.includes('Block 3:'));
x = await tool('set_proposal_status', { proposal: pid, status: 'sent' });
check('P19 with no errors it is marked sent', !x.err && x.text.includes('now marked sent'), x.text);
x = await tool('rewrite_block', { proposal: pid, block: '1', receives: 'Changed after sending.' });
check('P20 a sent proposal is not changed in place', x.err && x.text.includes('new_proposal_version'), x.text);
x = await tool('new_proposal_version', { proposal: pid });
const v2 = (x.text.match(/\(id ([0-9a-f]+)\)/) ?? [])[1];
check('P21 a new version starts as a draft with the same reference', !x.err && /version 2 \(id/.test(x.text) && v2 !== pid && x.text.includes(': draft'), x.text.slice(0, 120));
const ref = (x.text.match(/Proposal (\S+), version/) ?? [])[1];
x = await tool('get_proposal', { proposal: ref });
check('P22 a proposal is read by its reference (the latest version), with links to open it and download Word and PDF', !x.err && x.text.includes('version 2') && x.text.includes(`/proposals/${v2}`) && x.text.includes(`/api/proposals/${v2}/docx`) && x.text.includes(`/api/proposals/${v2}/pdf`));
x = await tool('list_proposals', { client: 'Haldiram' });
check('P23 the list shows both versions with status and total', !x.err && x.text.includes('v1') && x.text.includes('v2') && x.text.includes('sent') && x.text.includes('draft') && x.text.includes('incl. GST'), x.text);
// Every standard block must pass the checks as it stands, or the checks would cry wolf.
x = await tool('create_proposal', { client: 'BRPL', letterhead: 'Aayuda', blocks: blocks.map((b) => b.id), to_address: 'BSES Bhawan, Nehru Place, New Delhi 110019' });
check('P24 a proposal with every standard block, on the other letterhead, passes the checks untouched', !x.err && x.text.includes('Aayuda') && x.text.includes('Checks: no errors.'), x.text.split('Checks:')[1]?.slice(0, 600));
const word = await fetch(base + `/api/proposals/${v2}/docx`, { headers: { cookie: cookie() } });
check('P25 the Word file of a proposal made through Claude downloads', word.status === 200 && (await word.arrayBuffer()).byteLength > 5000, String(word.status));
const page2 = await asha.get(`/proposals/${v2}`);
check('P26 and it opens in the app for the team', page2.status === 200 && page2.html.includes('Noida plants'));

// ---- kinds of proposal: retainer, trading on a share of savings, RE100 by milestones
const fsx = await import('node:fs'); const libFile = `${process.env.DATA_DIR}/proposals-lib.json`;
x = await tool('proposal_templates', {});
check('T01 the templates list the three kinds of proposal with what each needs', ['- retainer: Retainer.', '- trading: Power trading on a share of savings.', '- re100: RE100 consultancy, by milestones.', 'Needs from the person:'].every((t) => x.text.includes(t)) && x.text.includes('Retainers:') && x.text.includes('Energy advisory retainer'));
x = await tool('create_proposal', { client: 'Moon Beverages', letterhead: 'jouleWise', type: 'retainer' });
check('T02 a retainer asks which retainer, naming the choices', x.err && x.text.includes('Say which retainer') && x.text.includes('Regulatory retainer'), x.text);
x = await tool('create_proposal', { client: 'Moon Beverages', letterhead: 'jouleWise', type: 'retainer', blocks: ['Energy advisory retainer'], to_address: 'Dasna, Ghaziabad 201015' });
check('T03 a retainer proposal carries the monthly fee for 12 months and its activities, and passes the checks', !x.err && x.text.includes('Kind: Retainer') && /12 × Rs 1,50,000/.test(x.text) && x.text.includes('Bills and tariff, every month') && x.text.includes('Checks: no errors.'), x.text.split('Fees (standard')[1]?.slice(0, 200) + x.text.split('Checks:')[1]?.slice(0, 200));
check('T04 {client} in the standard wording is filled with the client\'s name', x.text.includes('that affect Moon Beverages') && !x.text.includes('{client}'));
const rid = (x.text.match(/\(id ([0-9a-f]+)\)/) ?? [])[1];
x = await tool('change_blocks', { proposal: rid, add: ['PPA due diligence'], remove: ['1'] });
check('T05 a retainer proposal left without a monthly fee fails its check', x.text.includes('ERROR A retainer needs a fee charged per month'), x.text.split('Checks:')[1]?.slice(0, 200));
x = await tool('create_proposal', { client: 'Haldiram', letterhead: 'jouleWise', type: 'trading', to_address: 'C-31, Sector 62, Noida 201301' });
check('T06 a trading proposal starts from its three standard blocks with the share-of-savings fee', !x.err && x.text.includes('Kind: Power trading on a share of savings') && ['Block 1: IEX approvals', 'Block 2: ABT metering and data loggers', 'Block 3: Algo trading on IEX'].every((b) => x.text.includes(b)) && /Share of savings/.test(x.text) && x.text.includes('Checks: no errors.'), x.text.split('Checks:')[1]?.slice(0, 300));
const tidp = (x.text.match(/\(id ([0-9a-f]+)\)/) ?? [])[1];
x = await tool('change_blocks', { proposal: tidp, remove: ['Algo trading on IEX'] });
check('T07 without the share-of-savings block it fails its check', x.text.includes('ERROR A trading proposal on this model needs the share-of-savings fee'));
x = await tool('create_proposal', { client: 'SAEL', letterhead: 'jouleWise', type: 're100', to_address: 'New Delhi 110001' });
check('T08 an RE100 proposal starts from its four stages, each paid on milestones that add up to 100%', !x.err && x.text.includes('Kind: RE100 consultancy, by milestones') && x.text.includes('Block 4: Open access approvals to power flow') && x.text.includes('Payment:') && x.text.includes('Checks: no errors.'), x.text.split('Checks:')[1]?.slice(0, 300));
{
  const all = JSON.parse(fsx.readFileSync(`${process.env.DATA_DIR}/proposals.json`, 'utf8'));
  const p = all.list.find((q) => q.type === 're100'); p.items[1].payment = ['With purchase order / on submission: 50% / 40%'];
  fsx.writeFileSync(`${process.env.DATA_DIR}/proposals.json`, JSON.stringify(all));
  x = await tool('get_proposal', { proposal: p.id });
  check('T09 milestones that do not add up to 100% are caught', x.text.includes('the payment milestones add up to 90%, not 100%'), x.text.split('Checks:')[1]?.slice(0, 200));
}
x = await tool('create_proposal', { client: 'SAEL', letterhead: 'jouleWise', type: 'made-up' });
check('T10 an unknown kind is refused', x.err && x.text.includes('The kinds of proposal are'), x.text);
// A library saved before the retainers existed gets them once; one an admin then deletes stays deleted.
{
  const lib = JSON.parse(fsx.readFileSync(libFile, 'utf8'));
  lib.blocks = lib.blocks.filter((b) => b.area !== 'Retainers'); delete lib.packs;
  fsx.writeFileSync(libFile, JSON.stringify(lib));
  x = await tool('proposal_templates', {});
  const after = JSON.parse(fsx.readFileSync(libFile, 'utf8'));
  check('T11 an older library is given the three retainers once', after.blocks.filter((b) => b.area === 'Retainers').length === 3 && after.packs?.includes('retainers-1') && x.text.includes('Energy management retainer'));
  after.blocks = after.blocks.filter((b) => b.title !== 'Regulatory retainer');
  fsx.writeFileSync(libFile, JSON.stringify(after));
  x = await tool('proposal_templates', {});
  check('T12 a retainer an admin deletes afterwards is not put back', !x.text.includes('Regulatory retainer') && x.text.includes('Energy advisory retainer'));
}
const newPage = await asha.get('/proposals/new?type=trading');
const tickedIds = [...newPage.html.matchAll(/<input type="checkbox" name="block" checked="" value="([^"]+)"|<input type="checkbox" name="block" value="([^"]+)" checked=""/g)].length;
check('T13 the New proposal page offers the three kinds, and choosing one pre-ticks its blocks', ['Retainer', 'Power trading on a share of savings', 'RE100 consultancy, by milestones', 'Build it from blocks', 'Have these ready'].every((t) => newPage.html.includes(t)) && tickedIds === 3, `ticked ${tickedIds}`);

// ---- the house design through the connector: cover, work streams, key terms
{ // the retainers put back by the top-up test above have no amount: set the standard fee as an admin would
  const lib = JSON.parse(fsx.readFileSync(libFile, 'utf8'));
  for (const b of lib.blocks) for (const f of b.fees) if (f.kind === 'fixed' && !f.rate) f.rate = 150000;
  fsx.writeFileSync(libFile, JSON.stringify(lib));
}
x = await tool('create_proposal', { client: 'Moon Beverages', letterhead: 'jouleWise', type: 'retainer', blocks: ['Energy advisory retainer'], to_name: 'Moon Beverages Private Limited', kind_attn: 'Shri R. Mehta', to_address: 'Dasna, Ghaziabad 201015', subject: 'Techno-commercial proposal for a retainer engagement on the Dasna plant', strip_words: 'Dasna plant', title: 'Energy advisory, Dasna plant' });
const did = (x.text.match(/\(id ([0-9a-f]+)\)/) ?? [])[1];
check('D01 a proposal is made with its Kind Attn, subject and the words for the page strip', !x.err && x.text.includes('Kind Attn: Shri R. Mehta') && x.text.includes('Subject: Techno-commercial proposal for a retainer engagement on the Dasna plant') && x.text.includes('PROPOSAL / Moon Beverages / Dasna plant'), x.text.slice(0, 400));
check('D02 it starts with the standard key terms and terms and conditions of a retainer', x.text.includes('Key terms: Retainer / In advance') && x.text.includes('Terms and conditions: 14 standard clauses') && x.text.includes('Checks: no errors.'), x.text.split('Key terms:')[1]?.slice(0, 300));
x = await tool('rewrite_block', { proposal: did, block: '1', charge_label: 'Retainer', lead: 'JouleWise supports Moon Beverages for 12 months across two work streams.', work_streams: [{ title: 'Bills and tariff', points: ['Check each electricity bill against the tariff order.', 'Point out errors and avoidable charges.'] }, { title: 'Regulatory watch', points: ['Track orders that affect the Dasna plant.'] }], does: [] });
check('D03 a part is given an opening sentence and work streams, each with its points', !x.err && x.text.includes('Work streams:') && x.text.includes('1. Bills and tariff') && x.text.includes('- Point out errors and avoidable charges.') && x.text.includes('2. Regulatory watch') && x.text.includes('Lead: JouleWise supports Moon Beverages'), x.text.split('Block 1')[1]?.slice(0, 400));
x = await tool('edit_proposal_text', { proposal: did, headline_figures: [{ value: '12 months', label: 'Advisory retainer' }, { value: '₹1.5 lakh', label: 'Per month, plus GST' }], key_terms: [{ title: 'Retainer / In advance', text: 'The retainer is payable in advance, on the 1st of every month.' }] });
check('D04 headline figures and key terms are set', !x.err && x.text.includes('Headline figures: 12 months (Advisory retainer); ₹1.5 lakh (Per month, plus GST)') && x.text.includes('Key terms: Retainer / In advance: The retainer is payable in advance, on the 1st of every month.') && x.text.includes('Checks: no errors.'), x.text.split('Headline figures:')[1]?.slice(0, 200) + x.text.split('Checks:')[1]?.slice(0, 200));
x = await tool('edit_proposal_text', { proposal: did, headline_figures: [{ value: '₹1 lakh', label: 'Per month, plus GST' }] });
check('D05 a headline fee that is not the proposal\'s own fee is caught', x.text.includes('ERROR Headline figure "₹1 lakh" is not a fee in this proposal'), x.text.split('Checks:')[1]?.slice(0, 200));
await tool('edit_proposal_text', { proposal: did, headline_figures: [{ value: '12 months', label: 'Advisory retainer' }, { value: '₹1.5 lakh', label: 'Per month, plus GST' }] });
const page3 = await asha.get(`/api/proposals/${did}/pdf?noprint=1`);
const want3 = ['Kind Attn: Shri R. Mehta', 'Energy advisory, Dasna plant', 'Techno-commercial proposal for a retainer engagement on the Dasna plant', 'Work stream', 'Bills and tariff', 'Regulatory watch', 'Commercial offer', '₹1.5 lakh', 'per month', 'Extra, as applicable', 'Key terms', 'Terms and conditions', 'Accepted for', 'Moon Beverages Private Limited'];
check('D06 the printed page of a proposal made through Claude has the cover, work streams, commercial offer, key terms and terms', page3.status === 200 && want3.every((w) => page3.html.replace(/&#39;/g, "'").includes(w)) && !/\{(client|issuer|validity)\}/.test(page3.html.split('<article')[1] ?? ''), want3.filter((w) => !page3.html.includes(w)).join(' | '));
done();
