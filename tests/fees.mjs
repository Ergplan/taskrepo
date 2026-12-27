// Project fees (admins only) and the morning project email, on a local copy with a stand-in mail service.
// Start the app with CRON_SECRET=<made-up test value> RESEND_API_KEY=<made-up> MAIL_API_URL=http://127.0.0.1:3222/emails APP_URL=<BASE>; give this script the same CRON_SECRET.
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { Browser, check, done } from './lib.mjs';
const base = process.env.BASE;
const pw = () => randomBytes(12).toString('base64url');
const box = [];
const server = createServer((req, res) => { let raw = ''; req.on('data', (c) => (raw += c)); req.on('end', () => { box.push(JSON.parse(raw)); res.writeHead(200, { 'content-type': 'application/json' }).end('{"id":"t"}'); }); });
await new Promise((r) => server.listen(3222, '127.0.0.1', r));
async function mails(n) { for (let i = 0; i < 40 && box.length < n; i++) await new Promise((r) => setTimeout(r, 100)); await new Promise((r) => setTimeout(r, 600)); return box.splice(0); }
const day = (n) => new Date(Date.now() + 5.5 * 36e5 + n * 864e5).toISOString().slice(0, 10);
const text = (html) => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const asha = new Browser(), ajeet = new Browser(), ravi = new Browser(), tara = new Browser(), alok = new Browser();
const ashaPw = pw();
await asha.submit('/setup', 'Create admin account', { code: process.env.SETUP_CODE, name: 'Asha Admin', email: 'asha@example.test', password: ashaPw, confirm: ashaPw });
const join = async (b, name, email) => {
  await asha.submit('/team', 'Add person', { name, email, role: 'member' });
  const link = new URL((await mails(1))[0].text.match(/https?:\/\/\S+\/invite\/[A-Za-z0-9_-]+/)[0]).pathname, p = pw();
  await b.submit(link, 'Save password and sign in', { password: p, confirm: p });
};
await join(ajeet, 'Ajeet Singh', 'ajeet@example.test'); await join(ravi, 'Ravi Member', 'ravi@example.test'); await join(tara, 'Tara Quiet', 'tara@example.test');
let r = await asha.get('/');
const idOf = (name) => r.html.match(new RegExp(`<option value="([0-9a-f]{12})">${name}`))[1];
const raviId = idOf('Ravi Member'), taraId = idOf('Tara Quiet');
const P = '/projects/satya-renewables';
await asha.get('/projects');
await asha.submit(`${P}?tab=people`, 'Add to project', { userId: raviId }); await asha.submit(`${P}?tab=people`, 'Add to project', { userId: taraId });
await asha.submit(`${P}?tab=people`, 'Add and send link', { name: 'Alok Client', email: 'alok@satya.example.test' });
const got0 = await mails(3); const inv = got0.find((m) => m.to[0].startsWith('alok')); const ap = pw();
await alok.submit(new URL(inv.text.match(/https?:\/\/\S+\/invite\/[A-Za-z0-9_-]+/)[0]).pathname, 'Save password and sign in', { password: ap, confirm: ap });
// Sends a form taken from the admin's page with someone else's cookies: what a stale or forged page could do.
async function forge(b, path, marker, fields = {}) {
  const page = await asha.get(path);
  const form = [...page.html.matchAll(/<form[^>]*>.*?<\/form>/gs)].map((m) => m[0]).find((f) => [].concat(marker).every((m) => f.includes(m)));
  const body = new FormData();
  for (const m of form.matchAll(/<input type="hidden" name="([^"]*)"(?: value="([^"]*)")?/g)) body.append(m[1], m[2] ?? '');
  for (const [k, v] of Object.entries(fields)) { body.delete(k); body.append(k, v); }
  return b.request(path, { method: 'POST', body });
}

// ---- who sees fees
r = await asha.get(`${P}?tab=fees`); let t = text(r.html);
check('E01 an admin sees the Fees tab, starting with the terms from the proposal', r.html.includes('tab=fees') && t.includes('Admins only') && t.includes('retainer of ₹3 lakh a month plus GST for 12 months') && t.includes('₹9 lakh per MW DC including GST') && t.includes('No invoices recorded yet.'), t.slice(0, 300));
const closed = [];
for (const [who, b] of [['lead', ajeet], ['member', ravi], ['client', alok]]) {
  const menu = await b.get(P), page = await b.get(`${P}?tab=fees`), tt = text(page.html);
  if (menu.html.includes('tab=fees') || tt.includes('₹3 lakh') || tt.includes('Admins only') || tt.includes('Fee terms') || !tt.includes('of the plan done')) closed.push(who);
}
check('E02 the lead, a member and the client\'s person have no Fees tab; asking for it shows the overview', closed.length === 0, closed.join(','));
r = await asha.get('/projects/stellar-campa?tab=fees');
check('E03 Stellar Campa starts with its own terms from the agreement', text(r.html).includes('31% of verified energy cost savings') && text(r.html).includes('₹10,00,000 a month excluding GST'));

// ---- the retainer schedule
const terms = { note: 'Retainer ₹3 lakh a month plus GST; success fee ₹9 lakh per MW DC.', amount: '300000', gstPct: '18', first: day(-40), count: '12', day: '1', payDays: '7' };
r = await asha.submit(`${P}?tab=fees`, 'Save fee terms', terms); t = text(r.html);
const firstMonth = day(-40).slice(0, 7), todayM = day(0).slice(0, 7);
let dueNow = 1; for (let m = new Date(`${firstMonth}-01T00:00:00Z`), i = 1; i < 12; i++) { m.setUTCMonth(m.getUTCMonth() + 1); if (m.toISOString().slice(0, 10) <= day(0)) dueNow++; }
check('E04 the schedule lists 12 monthly invoices of ₹3,54,000 with GST, and marks those already due to be raised', r.html.includes('Fee terms saved.') && (r.html.match(/<th scope="row">[A-Z][a-z]{2,3} \d{4}<\/th>/g) ?? []).length === 12 && (text(r.html).match(/Due to be raised/g) ?? []).length === dueNow && t.includes('₹3,54,000') && t.includes('₹3,00,000 a month plus 18% GST, 12 invoices, payable within 7 days'), `${(text(r.html).match(/Due to be raised/g) ?? []).length} vs ${dueNow} ${firstMonth} ${todayM}`);
r = await asha.get(P); const lead0 = await ajeet.get(P);
check('E05 the overview tells admins, and only admins, that retainer invoices are due to be raised', text(r.html).includes(`${dueNow} retainer ${dueNow === 1 ? 'invoice is' : 'invoices are'} due to be raised`) && !text(lead0.html).includes('due to be raised'));
r = await asha.submit(`${P}?tab=fees`, ['Record invoice', `name="period" value="${firstMonth}"`], { no: 'JW/26-27/041', kind: 'retainer', date: day(-40), due: day(-33), amount: '300000', gst: '54000', what: 'Retainer, first month', note: '' }); t = text(r.html);
check('E06 an invoice is recorded from its row of the schedule', r.html.includes('Invoice JW/26-27/041 saved.') && t.includes('Raised, JW/26-27/041') && (text(r.html).match(/Due to be raised/g) ?? []).length === dueNow - 1 && /₹3,54,000\s+invoiced, with GST/.test(t) && t.includes('Overdue: ₹3,54,000'), t.match(/invoiced, with GST.{0,120}/)?.[0]);
r = await asha.submit(`${P}?tab=fees`, ['Record invoice', 'value="success" selected'], { no: 'jw/26-27/041', kind: 'other', date: day(-1), due: '', amount: '1000', gst: '0', what: '', note: '' });
const dupNo = r.html.includes('This project already has an invoice with that number.');
r = await asha.submit(`${P}?tab=fees`, ['Record invoice', 'value="success" selected'], { no: 'JW/26-27/099', kind: 'retainer', date: day(-39), due: '', amount: '300000', gst: '54000', what: '', note: '' });
check('E07 a second invoice with the same number, or a second retainer invoice for the same month, is refused', dupNo && r.html.includes('A retainer invoice for that month is already here.'));
const invId = (await asha.get(`${P}?tab=fees`)).html.match(/name="id" value="([0-9a-f]{12})"\/><label>Received so far/)?.[1];
const pay = (fields) => asha.submit(`${P}?tab=fees`, [`name="id" value="${invId}"`, 'Save payment'], fields);
r = await pay({ paid: '318600', tds: '30000', paidOn: day(-30) });
check('E08 a part payment with TDS leaves the rest due', r.html.includes('Payment recorded. ₹5,400 is still due on invoice JW/26-27/041.') && text(r.html).includes('Overdue: ₹5,400') && /₹30,000\s+TDS deducted by the client/.test(text(r.html)), text(r.html).match(/Payment recorded[^.]*\.[^.]*\./)?.[0]);
r = await pay({ paid: '400000', tds: '0', paidOn: day(-30) });
check('E09 more than the invoice cannot be recorded as received', r.html.includes('That is more than the invoice: ₹3,54,000 with GST.'));
r = await pay({ paid: '324000', tds: '30000', paidOn: day(-29) }); t = text(r.html);
check('E10 once paid in full, the invoice and its row of the schedule say so', r.html.includes('Invoice JW/26-27/041 is paid in full.') && t.includes('Paid, JW/26-27/041') && /₹0\s+still due/.test(t) && /\b0\s+overdue invoices/.test(t), t.match(/still due.{0,60}/)?.[0]);
r = await asha.submit(`${P}?tab=fees`, ['Record invoice', 'value="success" selected'], { no: 'JW/26-27/050', kind: 'success', date: day(-20), due: day(-13), amount: '45000000', gst: '0', what: 'Success fee, PPA for 50 MW DC', note: 'GST included in the fee' });
check('E11 a success fee invoice past its due date shows as overdue, here and on the admin\'s overview', text(r.html).includes('Overdue: ₹4,50,00,000') && /\b1\s+overdue invoice\b/.test(text(r.html)) && text((await asha.get(P)).html).includes('1 invoice is overdue') && !text((await ajeet.get(P)).html).includes('overdue'), text(r.html).match(/overdue.{0,80}/)?.[0]);
r = await asha.submit(`${P}?tab=fees`, ['Record invoice', 'value="success" selected'], { no: 'JW/26-27/051', kind: 'expenses', date: day(-2), due: day(-5), amount: '12000', gst: '0', what: 'Travel', note: '' });
check('E12 a due date before the invoice date is refused', r.html.includes('The due date is before the invoice date.'));

// ---- nobody else can change or read fees, even by sending the admin's forms
const tries = [];
for (const [who, b] of [['lead', ajeet], ['member', ravi], ['client', alok], ['outsider', new Browser()]]) {
  const x = await forge(b, `${P}?tab=fees`, 'Save fee terms', { note: `Changed by the ${who}` });
  const y = await forge(b, `${P}?tab=fees`, ['Record invoice', 'value="success" selected'], { no: `X-${who}`, kind: 'other', date: day(0), amount: '5', gst: '0' });
  const z = await forge(b, `${P}?tab=fees`, [`name="id" value="${invId}"`, 'Remove invoice']);
  if (who !== 'outsider' && !(x.html.includes('Only an admin can see or change fees.') && y.html.includes('Only an admin can see or change fees.') && z.html.includes('Only an admin can see or change fees.'))) tries.push(`${who} not refused`);
  if (/Changed by the|₹3,54,000|JW\/26-27/.test(x.html + y.html + z.html)) tries.push(`${who} saw fees`);
}
t = text((await asha.get(`${P}?tab=fees`)).html);
check('E13 the lead, a member, the client\'s person and a signed-out visitor cannot change fees by sending the admin\'s forms', tries.length === 0 && !t.includes('Changed by the') && !t.includes('X-lead') && t.includes('JW/26-27/041'), tries.join(' | '));
const logs = text((await ajeet.get(P)).html) + text((await ravi.get(`${P}?tab=plan`)).html) + text((await alok.get(P)).html);
check('E14 fee changes are not written in the project\'s log or anywhere the team and client can read', !/invoice|fee terms|JW\/26-27|3,54,000/i.test(logs), logs.match(/.{0,60}(invoice|fee terms).{0,60}/i)?.[0]);
r = await asha.submit(`${P}?tab=fees`, [`name="id" value="${invId}"`, 'Remove invoice'], {});
check('E15 an invoice is removed only after a confirmation', r.html.includes('Invoice removed.') && !text(r.html).includes('Paid, JW/26-27/041') && (text(r.html).match(/Due to be raised/g) ?? []).length === dueNow);

// ---- the morning email about projects
const cron = (secret) => fetch(base + '/api/projects/cron', { headers: secret ? { authorization: `Bearer ${secret}` } : {} });
check('E16 the morning job answers only to its own secret', (await cron('')).status === 401 && (await cron('wrong-secret')).status === 401);
r = await asha.get(`${P}?tab=plan`);
const acts = [...r.html.matchAll(/<li id="a-([0-9a-f]{12})"[^>]*><b>([^<]*)<\/b>/g)].map((m) => ({ id: m[1], title: m[2] }));
const s1 = r.html.match(/<option value="([0-9a-f]{12})">1\. /)[1];
await asha.submit(`${P}?tab=plan`, [`name="id" value="${acts[1].id}"`, 'Save activity'], { title: acts[1].title, streamId: s1, ownerId: raviId, start: day(-10), end: day(1), auto: 'on', progress: '0', note: '' });
await asha.submit(`${P}?tab=tasks`, ['Add task', 'name="where"'], { title: 'Collect EPC benchmark rates', details: '', assigneeId: raviId, where: `a:${acts[0].id}`, priority: 'normal', due: day(-1) });
await asha.submit(`${P}?tab=tasks`, ['Add task', 'name="where"'], { title: 'Far away task', details: '', assigneeId: raviId, where: `a:${acts[0].id}`, priority: 'normal', due: day(30) });
await asha.submit(`${P}?tab=plan`, ['Add key date', 'placeholder="EPC contract awarded"'], { title: 'EPC contract awarded', date: day(3), streamId: '' });
await mails(3);
r = await cron(process.env.CRON_SECRET); const sent = await r.json(); const got = await mails(2);
const toRavi = got.find((m) => m.to[0].startsWith('ravi')), toLead = got.find((m) => m.to[0].startsWith('ajeet'));
check('E17 each person gets one email with what is theirs and late or due within two days', r.status === 200 && !!toRavi && toRavi.subject === 'Satya Renewables: 2 items need you' && toRavi.text.includes('Task: Collect EPC benchmark rates, was due') && toRavi.text.includes(`Activity: ${acts[1].title}, due`) && !toRavi.text.includes('Far away task') && !toRavi.text.includes('Key date'), JSON.stringify(got.map((m) => [m.to[0], m.subject])));
check('E18 the lead also gets the key dates of the coming week, and people with nothing due get no email', !!toLead && toLead.text.includes('Key date: EPC contract awarded') && !got.some((m) => m.to[0].startsWith('tara') || m.to[0].startsWith('alok') || m.to[0].startsWith('asha')) && sent.emails === got.length, `${sent.emails} ${got.length}`);
check('E19 the morning email carries no fees', !/₹|invoice|retainer of/i.test(got.map((m) => m.text).join(' ')));
r = await cron(process.env.CRON_SECRET);
check('E20 a second run the same day sends nothing', (await r.json()).emails === 0 && (await mails(0)).length === 0);
done();
