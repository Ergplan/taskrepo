import { PARTY } from './board';
import { getState, shortDate, today, type User } from './data';
import * as ops from './ops';
import * as pr from './proposals';
import type { Block, Fee, Item, Proposal } from './proposals';
import { read, str, write } from './tools';
import { TYPES, typeErrors, typeOf } from './pr-types';
import { money } from './pr-html';

// Proposals for a person's Claude (through /mcp). The rules the team asked for are built into the tools, not left to
// the model: a proposal is made only from the standard blocks and letterheads; fees and payment terms always come
// from the block and cannot be changed here; a block's wording may be rewritten for one client (that proposal only,
// never the library); and every change comes back with a check for errors.

const list = { type: 'array', items: str, maxItems: 40 } as const;
// What the printed proposal is made of, so the model knows which tool fills which part.
const PARTS = 'The printed proposal has a cover letter (addressee with Kind Attn, title, subject, opening paragraphs, up to four headline figures and one card per part), the scope of each part (an opening sentence and numbered work streams), the commercial offer (fee, GST and payment per part, what is outside the fee, key terms), and the standard terms and conditions with signature blocks.';
const pairs = (a: string, b: string, what: string) => ({ type: 'array', maxItems: 4, description: what, items: { type: 'object', properties: { [a]: str, [b]: str }, required: [a, b] } }) as const;
const COVER = { kind_attn: { type: 'string', description: 'The person the proposal is addressed to, e.g. Shri A. Gupta.' }, subject: { type: 'string', description: 'The subject line of the letter, one sentence.' }, strip_words: { type: 'string', description: 'A few words for the strip at the top of every page, after the client\'s name, e.g. Jhansi 130 MW AC.' } } as const;
const RULES = 'Rules: use only the standard blocks from proposal_templates; never invent scope, fees or terms. Fees and payment terms are standard and cannot be changed here. Write plain, clear English in short sentences. After any change, read the Checks in the result and fix every error before telling the person the proposal is ready.';

export const prTools = [
  {
    name: 'proposal_templates',
    title: 'Proposal templates',
    description: 'The standard material every proposal is built from: the kinds of proposal (retainer, power trading on a share of savings, RE100 consultancy by milestones) with what each needs from the person, the letterheads, and the standard scope blocks by area with their standard fees. Give block (an id or exact title) to read one block\'s full standard wording. Call this before create_proposal.',
    inputSchema: { type: 'object', properties: { block: str } },
    annotations: read,
  },
  {
    name: 'list_proposals',
    title: 'List proposals',
    description: 'Proposals in jouleWise Tasks, newest first, with reference, version, client, status and total. Filter by client or status (draft, sent, accepted, lost).',
    inputSchema: { type: 'object', properties: { client: str, status: { type: 'string', enum: [...pr.STATUSES] } } },
    annotations: read,
  },
  {
    name: 'get_proposal',
    title: 'Read a proposal',
    description: 'Everything in one proposal: addressee, covering text, each block\'s wording and fees, totals, the checks for errors, and the links to open it and to download it as Word or PDF. Give its id or its reference.',
    inputSchema: { type: 'object', properties: { proposal: str }, required: ['proposal'] },
    annotations: read,
  },
  {
    name: 'create_proposal',
    title: 'Make a proposal',
    description: `Make a draft proposal for an existing client from standard blocks, on one of the letterheads. It gets the next reference number, the blocks' standard wording, their standard fees and the standard terms. ${PARTS} ${RULES}`,
    inputSchema: {
      type: 'object',
      properties: {
        client: { type: 'string', description: 'An existing client (see list_clients). A new client is added in the app first.' },
        letterhead: { type: 'string', description: 'Letterhead id or name from proposal_templates.' },
        type: { type: 'string', enum: TYPES.map((t) => t.id), description: 'The kind of proposal, when it is one of the standard kinds. It sets the covering text and, when blocks is left out, the standard blocks it starts from. Ask the person for everything the type lists under "needs" before drafting.' },
        blocks: { ...list, description: 'Standard block ids or exact titles, in the order they should appear. May be left out when type is given (except for a retainer, where the person says which retainer).' },
        to_name: { type: 'string', description: 'The company the proposal is addressed to, in full.' }, ...COVER, to_address: str, salutation: str, title: { type: 'string', description: 'The headline: the site or the work, under 60 characters.' }, intro: str, background: { type: 'string', description: 'The second paragraph of the letter.' },
      },
      required: ['client', 'letterhead'],
    },
    annotations: write,
  },
  {
    name: 'edit_proposal_text',
    title: 'Change a proposal\'s covering text',
    description: `Change a draft proposal's cover: the addressee (to_name, kind_attn, to_address), date (YYYY-MM-DD), strip_words, title, subject, salutation, intro and background (the two opening paragraphs), headline_figures and key_terms. Only what is given changes. Scope and fees are changed with the block tools; the terms and conditions are standard and are changed only in the app. ${PARTS} ${RULES}`,
    inputSchema: { type: 'object', properties: { proposal: str, to_name: str, ...COVER, to_address: str, salutation: str, title: str, intro: str, background: str, date: str,
      headline_figures: pairs('value', 'label', 'Up to four figures for the cover, each a value (the big text, e.g. "130 MW AC", "12 months", "₹3 lakh") and a label (the small text under it, e.g. "Per month, plus GST"). Use only figures the person gave or that are in the proposal; a fee figure must be the proposal\'s own fee. An empty list shows the fees instead.'),
      key_terms: pairs('title', 'text', 'Up to four terms shown beside the fees, each a title written as "Retainer / In advance" and one or two sentences. They must agree with the fees, payment terms and terms and conditions of the proposal.') }, required: ['proposal'] },
    annotations: write,
  },
  {
    name: 'rewrite_block',
    title: 'Reword a block for this client',
    description: `Rewrite the wording of one block (one part) inside a draft proposal so it fits this client: its title, timing, charge_label, the opening sentence of its scope (lead), its work_streams, other scope lines (does), the summary for the cover (receives), what the client provides (client_gives), and what is included. Only what is given changes, in this proposal only; the standard library is untouched. The block's fees and payment terms stay standard. Keep the meaning and the scope of the standard block: tailor it, do not add work that is not in it. ${RULES}`,
    inputSchema: { type: 'object', properties: { proposal: str, block: { type: 'string', description: 'The block\'s title in this proposal, or its number (1 for the first).' }, title: str, timing: str, charge_label: { type: 'string', description: 'How the part is charged, in a word or two, shown after PART A: Retainer, Success fee. Must describe the block\'s own fee.' }, lead: { type: 'string', description: 'One or two sentences under the part heading.' }, work_streams: { type: 'array', maxItems: 12, description: 'The scope as work streams, each with a title and its points. Use for a retainer or any part with several streams of work.', items: { type: 'object', properties: { title: str, points: list }, required: ['title', 'points'] } }, does: list, receives: str, client_gives: list, included: list }, required: ['proposal', 'block'] },
    annotations: write,
  },
  {
    name: 'change_blocks',
    title: 'Add or remove blocks',
    description: `Add standard blocks to a draft proposal (with their standard wording and fees), or remove blocks from it. Give add and/or remove as block ids or exact titles. ${RULES}`,
    inputSchema: { type: 'object', properties: { proposal: str, add: list, remove: list }, required: ['proposal'] },
    annotations: write,
  },
  {
    name: 'reset_block',
    title: 'Put a block back to standard',
    description: 'Put one block in a draft proposal back to the standard wording and fees from the library.',
    inputSchema: { type: 'object', properties: { proposal: str, block: str }, required: ['proposal', 'block'] },
    annotations: write,
  },
  {
    name: 'set_proposal_status',
    title: 'Mark a proposal\'s status',
    description: 'Mark a proposal draft, sent, accepted or lost. Marking it sent is refused while the checks show errors.',
    inputSchema: { type: 'object', properties: { proposal: str, status: { type: 'string', enum: [...pr.STATUSES] } }, required: ['proposal', 'status'] },
    annotations: write,
  },
  {
    name: 'new_proposal_version',
    title: 'Start a new version',
    description: 'Copy a proposal into a new draft version with the same reference; the earlier version stays as it was. Use this to change a proposal that has been sent or accepted.',
    inputSchema: { type: 'object', properties: { proposal: str }, required: ['proposal'] },
    annotations: write,
  },
];

const site = () => process.env.APP_URL ?? 'https://tasks.joulewise.tech';
const same = (a: string, b: string) => a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase();
const feeLine = (f: Fee) =>
  f.kind === 'fixed' && !f.rate ? `${f.description}: no standard amount set yet (${f.basis})`
  : f.kind === 'free' ? `${f.description}: Nil (${f.basis})`
  : f.kind === 'variable' ? `${f.description}: ${[f.rateText, f.amountText].filter(Boolean).join(', ')} (${f.basis})`
  : `${f.description}: Rs ${pr.rupees(pr.feeAmount(f))}${f.qty !== 1 ? ` (${f.qty} × Rs ${pr.rupees(f.rate)})` : ''} (${f.basis})`;
const feesKey = (fees: Fee[]) => JSON.stringify(fees.map((f) => [f.kind, f.description, f.basis, f.qty, f.rate, f.rateText, f.amountText]));

async function find(which: unknown): Promise<Proposal> {
  const key = String(which ?? '').trim();
  const all = await pr.proposals();
  const hit = all.find((p) => p.id === key) ?? all.filter((p) => same(p.ref, key)).sort((a, b) => b.version - a.version)[0];
  if (!hit) throw new ops.Refused('No proposal with that id or reference. Use list_proposals to see them.');
  return hit;
}
function draft(p: Proposal) {
  if (p.status !== 'draft') throw new ops.Refused(`This proposal is marked ${p.status}, so it is not changed in place. Use new_proposal_version to start a new draft version, then change that.`);
}
function blockFrom(all: Block[], which: unknown): Block {
  const key = String(which ?? '').trim();
  const hit = all.find((b) => b.id === key) ?? all.find((b) => same(b.title, key));
  if (!hit) throw new ops.Refused(`No standard block called "${key}". Use proposal_templates to see the standard blocks.`);
  return hit;
}
function itemIn(p: Proposal, which: unknown): number {
  const key = String(which ?? '').trim();
  const n = /^\d+$/.test(key) ? Number(key) - 1 : p.items.findIndex((it) => same(it.title, key) || it.blockId === key);
  if (!p.items[n]) throw new ops.Refused(`This proposal has no block "${key}". Its blocks are: ${p.items.map((it, i) => `${i + 1}. ${it.title}`).join('; ') || 'none'}.`);
  return n;
}

// The checks: things that must be right before a proposal goes out (errors), and things worth a look (notes).
export async function checks(p: Proposal) {
  const errors: string[] = [], notes: string[] = [];
  const state = await getState();
  const library = await pr.blocks();
  if (!p.items.length) errors.push('No scope blocks: add at least one with change_blocks.');
  const type = typeOf(p.type);
  if (type && p.items.length) errors.push(...typeErrors(type, p.items));
  if (!p.toName.trim()) errors.push('No addressee name.');
  if (!p.toAddress.trim()) errors.push('No addressee address (to_address).');
  if (!p.intro.trim()) errors.push('The opening paragraph (intro) is empty.');
  // A money figure on the cover must be one of the proposal's own fees: the headline cannot say what the offer does not.
  const squash = (s: string) => s.toLowerCase().replace(/rs\.?/g, '₹').replace(/[\s,]/g, '');
  const feeTexts = new Set(p.items.flatMap((it) => it.fees).flatMap((f) => (f.kind === 'fixed' ? [money(f.rate), `₹${pr.rupees(f.rate)}`, money(pr.feeAmount(f)), `₹${pr.rupees(pr.feeAmount(f))}`] : [f.rateText, f.amountText])).map(squash));
  for (const s of p.stats) if (/^(₹|rs\.?\s)/i.test(s.value.trim()) && !feeTexts.has(squash(s.value))) errors.push(`Headline figure "${s.value}" is not a fee in this proposal. Use the fee as it stands in the commercial offer.`);
  if (!(p.subject ?? '').trim()) notes.push('No subject line: the cover reads better with one (subject).');
  if (p.title.length > 70) notes.push('The title is long for a headline; keep it under 60 characters and put the detail in the subject.');
  const texts: [string, string][] = [['title', p.title], ['subject', p.subject ?? ''], ['summary', p.summary], ['intro', p.intro], ['background', p.background], ['addressee', `${p.toName} ${p.attn ?? ''} ${p.toAddress}`],
    ['headline figures', p.stats.map((s) => `${s.value} ${s.label}`).join('\n')], ['key terms', (p.keyTerms ?? []).map((k) => `${k.title} ${k.text}`).join('\n')]];
  for (const [i, it] of p.items.entries()) {
    const at = `Block ${i + 1} (${it.title})`;
    if (!pr.doesLines(it).length) errors.push(`${at}: the scope is empty (no work streams and no "what we do" lines).`);
    if (!it.receives.trim()) errors.push(`${at}: "what the client receives" is empty.`);
    if (!it.fees.length) errors.push(`${at}: no fee line.`);
    if (it.fees.some((f) => f.kind === 'fixed' && !f.rate)) errors.push(`${at}: the standard block has no fee amount yet, so there is no standard fee to use. Do not make one up: the person fills the amount in the app (open the proposal), or an admin sets the standard fee in Proposals, Blocks.`);
    const std = library.find((b) => b.id === it.blockId);
    if (!std) notes.push(`${at}: this block is no longer in the standard library.`);
    else {
      if (feesKey(std.fees) !== feesKey(it.fees)) notes.push(`${at}: the fee differs from the standard block (it was changed in the app). Standard: ${std.fees.map(feeLine).join('; ')}.`);
      if (JSON.stringify(std.payment) !== JSON.stringify(it.payment)) notes.push(`${at}: the payment terms differ from the standard block.`);
      if (JSON.stringify([std.title, std.timing, std.does, std.receives, std.clientGives, std.included, std.streams ?? [], std.lead ?? '']) !== JSON.stringify([it.title, it.timing, it.does, it.receives, it.clientGives, it.included, it.streams ?? [], it.lead ?? ''])) notes.push(`${at}: wording tailored for this client.`);
    }
    texts.push([at, [it.title, it.timing, it.lead ?? '', ...pr.doesLines(it), it.receives, ...it.clientGives, ...it.included, ...it.actuals].join('\n')]);
  }
  // Another client's name left in the text is the classic copy-and-paste error.
  const others = ops.clientNames(state).filter((n) => n.length >= 4 && n !== PARTY && !same(n, p.client) && !/^(internal|general|business development)$/i.test(n) && !p.client.toLowerCase().includes(n.toLowerCase()) && !n.toLowerCase().includes(p.client.toLowerCase()));
  const word = (n: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'iu');
  for (const [where, text] of texts) {
    for (const n of others) if (word(n).test(text)) errors.push(`${where}: mentions "${n}", which is a different client.`);
    const left = text.replace(/\{(client|issuer|validity)\}/g, '').match(/\{[^}]*\}|\[[^\]]*\]|\bTBD\b|\bTBC\b|\bXX+\b|lorem ipsum|_{3,}|\?\?+/i);
    if (left) errors.push(`${where}: has a placeholder left in it ("${left[0]}").`);
    const twice = text.match(/\b(\p{L}{2,})[ \t]+\1\b/iu); // on one line: a line that ends with the word the next begins with is fine
    if (twice && !/^(that|had)$/i.test(twice[1])) errors.push(`${where}: a word is repeated ("${twice[0]}").`);
    const long = text.split(/(?<=[.!?])\s+|\n+/).find((s) => s.split(/\s+/).length > 45);
    if (long) notes.push(`${where}: a sentence runs over 45 words; shorter sentences read more clearly ("${long.slice(0, 60)}…").`);
  }
  return { errors, notes };
}

async function show(p: Proposal) {
  const issuer = (await pr.issuers()).find((i) => i.id === p.issuerId);
  const t = pr.totals(p);
  const c = await checks(p);
  const nums = pr.feeNumbers(p.items);
  return [
    `Proposal ${p.ref}, version ${p.version} (id ${p.id}): ${p.status}`,
    ...(typeOf(p.type) ? [`Kind: ${typeOf(p.type)!.name}`] : []),
    `Client: ${p.client}. Letterhead: ${issuer?.legal ?? 'unknown'}. Dated ${shortDate(p.date)}, valid ${p.validity} days.`,
    `To: ${p.toName || '(no name)'}${p.attn ? `, Kind Attn: ${p.attn}` : ' (no Kind Attn)'}${p.toAddress ? `, ${p.toAddress.replace(/\n/g, ', ')}` : ' (no address)'}`,
    `Strip at the top of each page: PROPOSAL / ${p.client}${p.tag ? ` / ${p.tag}` : ''}`,
    `Subject: ${p.subject || '(none)'}`,
    `Headline figures: ${p.stats.length ? p.stats.map((s) => `${s.value} (${[s.label, s.note].filter(Boolean).join(', ')})`).join('; ') : '(none set: the fees are shown)'}`,
    `Title: ${p.title}${p.titleTail ? ` ${p.titleTail}` : ''}`,
    p.summary && `Summary: ${p.summary}`,
    `${p.salutation}\nIntro: ${p.intro || '(empty)'}`,
    p.background && `Background: ${p.background}`,
    ...p.items.map((it, i) => [
      `\nBlock ${i + 1}: ${it.title}${it.timing ? ` (${it.timing})` : ''}`,
      ...(it.lead ? [`  Lead: ${pr.fill(it.lead, p.client)}`] : []),
      ...(it.streams?.length ? [`  Work streams:\n${it.streams.map((s, k) => `    ${k + 1}. ${s.title}\n${s.points.map((x) => `       - ${pr.fill(x, p.client)}`).join('\n')}`).join('\n')}`] : []),
      ...(it.does.length || !it.streams?.length ? [`  What we do:\n${it.does.map((d) => `    - ${pr.fill(d, p.client)}`).join('\n') || '    (empty)'}`] : []),
      `  The client receives: ${pr.fill(it.receives, p.client) || '(empty)'}`,
      it.clientGives.length ? `  The client provides: ${it.clientGives.join('; ')}` : '',
      it.included.length ? `  Included: ${it.included.join('; ')}` : '',
      `  Fees (standard, not changeable here):\n${it.fees.map((f, k) => `    ${nums[i][k]}. ${feeLine(f)}`).join('\n') || '    (none)'}`,
      it.payment.length ? `  Payment: ${it.payment.join('; ')}` : '',
    ].filter(Boolean).join('\n')),
    `\nKey terms: ${(p.keyTerms ?? []).map((k) => `${k.title}: ${pr.fill(k.text, p.client).replaceAll('{issuer}', issuer?.short ?? '')}`).join(' | ') || '(none)'}`,
    `Terms and conditions: ${p.terms.length} standard clauses (${p.terms.map((x) => x.title).join(', ')}). Changed only in the app.`,
    `\nTotals: Rs ${pr.rupees(t.subtotal)} + GST ${p.gst}% Rs ${pr.rupees(t.gst)} = Rs ${pr.rupees(t.total)}${p.items.some((it) => it.fees.some((f) => f.kind === 'variable')) ? ', plus the variable fees above' : ''}`,
    `\nChecks: ${c.errors.length ? `${c.errors.length} error(s) to fix before it goes out:\n${c.errors.map((e) => `  ERROR ${e}`).join('\n')}` : 'no errors.'}${c.notes.length ? `\n${c.notes.map((n) => `  Note: ${n}`).join('\n')}` : ''}`,
    `\nOpen: ${site()}/proposals/${p.id}\nWord: ${site()}/api/proposals/${p.id}/docx\nPDF: ${site()}/api/proposals/${p.id}/pdf`,
  ].filter(Boolean).join('\n');
}

const given = (args: Record<string, unknown>, map: Record<string, string>) =>
  Object.fromEntries(Object.entries(map).filter(([from]) => typeof args[from] === 'string').map(([from, to]) => [to, args[from]]));
const TEXT = { to_name: 'toName', kind_attn: 'attn', subject: 'subject', strip_words: 'tag', to_address: 'toAddress', salutation: 'salutation', title: 'title', summary: 'summary', intro: 'intro', background: 'background' };
const pairList = (v: unknown, a: string, b: string) => (Array.isArray(v) ? v.slice(0, 4).map((x) => ({ a: String((x as Record<string, unknown>)?.[a] ?? '').trim(), b: String((x as Record<string, unknown>)?.[b] ?? '').trim() })).filter((x) => x.a) : null);

export async function callPr(me: User, name: string, args: Record<string, unknown>): Promise<string> {
  switch (name) {
    case 'proposal_templates': {
      const [heads, all] = await Promise.all([pr.issuers(), pr.blocks()]);
      if (args.block) {
        const b = blockFrom(all, args.block);
        return [
          `Standard block ${b.id}: ${b.title} (${b.area})${b.timing ? `, ${b.timing}` : ''}`,
          `What we do:\n${pr.doesLines(b).map((d) => `  - ${d}`).join('\n')}`,
          `The client receives: ${b.receives}`,
          b.clientGives.length ? `The client provides: ${b.clientGives.join('; ')}` : '',
          b.included.length ? `Included: ${b.included.join('; ')}` : '',
          b.actuals.length ? `At actuals: ${b.actuals.join('; ')}` : '',
          `Standard fees:\n${b.fees.map((f) => `  - ${feeLine(f)}`).join('\n')}`,
          b.payment.length ? `Payment: ${b.payment.join('; ')}` : '',
        ].filter(Boolean).join('\n');
      }
      const areas = [...new Set(all.map((b) => b.area))];
      return [
        'Kinds of proposal (give the id as type in create_proposal):',
        ...TYPES.map((t) => `- ${t.id}: ${t.name}. ${t.line} Starts from: ${t.blocks.join(', ') || `one or more of the ${t.area} blocks, as the person chooses`}. Needs from the person: ${t.asks.join('; ')}.`),
        '\nLetterheads:',
        ...heads.map((h) => `- ${h.short} (id ${h.id}): ${h.legal}`),
        '\nStandard blocks:',
        ...areas.flatMap((a) => [`${a}:`, ...all.filter((b) => b.area === a).map((b) => `- [${b.id}] ${b.title}${b.timing ? ` (${b.timing})` : ''}. Fees: ${b.fees.map(feeLine).join('; ') || 'none set'}`)]),
        `\n${RULES}`,
      ].join('\n');
    }
    case 'list_proposals': {
      const status = pr.STATUSES.includes(args.status as pr.Status) ? args.status : '';
      const client = String(args.client ?? '').trim();
      const all = (await pr.proposals()).filter((p) => (!status || p.status === status) && (!client || same(p.client, client)));
      return all.slice(0, 50).map((p) => `- ${p.ref} v${p.version} (id ${p.id}): ${p.client}, ${p.status}, ${p.title}, Rs ${pr.rupees(pr.totals(p).total)} incl. GST, updated ${shortDate(p.updatedAt)}`).join('\n') || 'No proposals match.';
    }
    case 'get_proposal':
      return show(await find(args.proposal));
    case 'create_proposal': {
      const state = await getState();
      const client = ops.clientNames(state).find((n) => same(n, String(args.client ?? '')));
      if (!client) throw new ops.Refused(`"${args.client ?? ''}" is not a client yet. Use list_clients to see the clients, or ask the person to add the client in the app first.`);
      const heads = await pr.issuers();
      const want = String(args.letterhead ?? '').trim().toLowerCase();
      const head = heads.find((h) => h.id === want) ?? heads.find((h) => same(h.short, want) || same(h.legal, want)) ?? (want.length >= 4 ? heads.filter((h) => `${h.short} ${h.legal}`.toLowerCase().includes(want)) : []).find((_, i, a) => a.length === 1);
      if (!head) throw new ops.Refused(`Say which letterhead: ${heads.map((h) => h.short).join(' or ')}.`);
      const all = await pr.blocks();
      const type = args.type ? typeOf(args.type) : null;
      if (args.type && !type) throw new ops.Refused(`The kinds of proposal are: ${TYPES.map((t) => t.id).join(', ')}.`);
      const asked = Array.isArray(args.blocks) && args.blocks.length ? args.blocks : type?.blocks ?? [];
      const wanted = asked.map((b) => blockFrom(all, b));
      if (!wanted.length) throw new ops.Refused(type?.area ? `Say which ${type.name.toLowerCase()}: ${all.filter((b) => b.area === type.area).map((b) => b.title).join(', ')}. Ask the person if they have not said.` : 'Choose at least one standard block (see proposal_templates).');
      let p = await pr.createProposal(me, client, head.id, today(), wanted.map((b) => b.id), type?.id ?? '');
      // createProposal keeps the library's order; the person's order is the one asked for.
      const order = wanted.map((b) => b.id);
      const items = [...p.items].sort((a, b) => order.indexOf(a.blockId) - order.indexOf(b.blockId));
      p = await pr.saveProposal(me, { ...p, items, ...given(args, TEXT) });
      return `Draft made.\n${await show(p)}`;
    }
    case 'edit_proposal_text': {
      const p = await find(args.proposal);
      draft(p);
      const patch = given(args, TEXT);
      if (typeof args.date === 'string') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(args.date)) throw new ops.Refused('Give the date as YYYY-MM-DD.');
        patch.date = args.date;
      }
      const figures = pairList(args.headline_figures, 'value', 'label');
      if (figures) patch.stats = figures.map((x) => ({ value: x.a, label: x.b, note: '' }));
      const terms = pairList(args.key_terms, 'title', 'text');
      if (terms) patch.keyTerms = terms.map((x) => ({ title: x.a, text: x.b }));
      if (!Object.keys(patch).length) throw new ops.Refused('Say what to change.');
      return `Saved.\n${await show(await pr.saveProposal(me, { ...p, ...patch }))}`;
    }
    case 'rewrite_block': {
      const p = await find(args.proposal);
      draft(p);
      const n = itemIn(p, args.block);
      const it: Item = { ...p.items[n] };
      const lines = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x ?? '').trim()).filter(Boolean) : null);
      let changed = 0;
      for (const k of ['title', 'timing', 'receives'] as const) if (typeof args[k] === 'string' && (args[k] as string).trim()) { it[k] = args[k] as string; changed++; }
      for (const [from, to] of [['does', 'does'], ['client_gives', 'clientGives'], ['included', 'included']] as const) {
        const v = lines(args[from]);
        if (v) { it[to] = v; changed++; }
      }
      if (Array.isArray(args.work_streams)) { it.streams = args.work_streams as pr.Stream[]; changed++; }
      if (typeof args.lead === 'string') { it.lead = args.lead; changed++; }
      if (typeof args.charge_label === 'string') { it.label = args.charge_label; changed++; }
      if (!pr.doesLines(it).length) throw new ops.Refused('A block needs its scope: work streams or at least one "what we do" line.');
      // Fees and payment terms are never taken from the request: they stay as they are in the proposal.
      if (!changed) throw new ops.Refused('Say what to reword: title, timing, charge_label, lead, work_streams, does, receives, client_gives or included.');
      const items = p.items.map((old, i) => (i === n ? { ...it, fees: old.fees, payment: old.payment, actuals: old.actuals, blockId: old.blockId, area: old.area } : old));
      return `Block ${n + 1} reworded for ${p.client}. Its fees and payment terms are unchanged.\n${await show(await pr.saveProposal(me, { ...p, items }))}`;
    }
    case 'change_blocks': {
      const p = await find(args.proposal);
      draft(p);
      const all = await pr.blocks();
      const add = (Array.isArray(args.add) ? args.add : []).map((b) => blockFrom(all, b));
      const gone = new Set((Array.isArray(args.remove) ? args.remove : []).map((b) => itemIn(p, b)));
      if (!add.length && !gone.size) throw new ops.Refused('Say which blocks to add or remove.');
      const dup = add.find((b) => p.items.some((it, i) => it.blockId === b.id && !gone.has(i)));
      if (dup) throw new ops.Refused(`"${dup.title}" is already in this proposal.`);
      const items = [...p.items.filter((_, i) => !gone.has(i)), ...add.map(pr.itemOf)];
      return `Blocks changed.\n${await show(await pr.saveProposal(me, { ...p, items }))}`;
    }
    case 'reset_block': {
      const p = await find(args.proposal);
      draft(p);
      const n = itemIn(p, args.block);
      const std = (await pr.blocks()).find((b) => b.id === p.items[n].blockId);
      if (!std) throw new ops.Refused('That block is no longer in the standard library, so there is nothing to put it back to.');
      const items = p.items.map((old, i) => (i === n ? pr.itemOf(std) : old));
      return `Block ${n + 1} is back to the standard wording and fees.\n${await show(await pr.saveProposal(me, { ...p, items }))}`;
    }
    case 'set_proposal_status': {
      const p = await find(args.proposal);
      const status = pr.STATUSES.includes(args.status as pr.Status) ? (args.status as pr.Status) : null;
      if (!status) throw new ops.Refused('Status is draft, sent, accepted or lost.');
      if (status === 'sent') {
        const c = await checks(p);
        if (c.errors.length) throw new ops.Refused(`Not marked sent: the checks show ${c.errors.length} error(s) to fix first.\n${c.errors.map((e) => `ERROR ${e}`).join('\n')}`);
      }
      const saved = await pr.saveProposal(me, { ...p, status });
      return `${saved.ref} v${saved.version} is now marked ${saved.status}.`;
    }
    case 'new_proposal_version': {
      const p = await pr.newVersion(me, (await find(args.proposal)).id);
      return `Version ${p.version} started as a draft.\n${await show(p)}`;
    }
    default:
      throw new ops.Refused(`Unknown tool ${name}.`);
  }
}
