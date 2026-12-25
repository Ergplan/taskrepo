import type { Item, Line } from './proposals';

// The kinds of proposal the team writes most. A type says which standard blocks it starts from, how it is charged,
// what has to be known before it can be written, and what must be true of it before it goes out. Plain data, so the
// New proposal page, the connector and the checks all read the same thing.
export type PType = {
  id: string;
  name: string;
  line: string; // what it is, in one line
  model: 'retainer' | 'savings' | 'milestone';
  area?: string; // the person chooses among this area's blocks (retainers)
  blocks: string[]; // standard block titles it starts from
  kind: string; // printed above the title
  engagement: string; // printed after it: Retainer engagement
  terms: Line[]; // the standard terms and conditions for this kind; {client}, {issuer} and {validity} are filled in
  keyTerms: Line[]; // the terms shown beside the fees
  intro: string;
  asks: string[]; // what the writer needs from the person before drafting
};

// The standard terms and conditions. The clauses follow the house wording; each kind of proposal adds its own first
// clauses on term and fee. {client}, {issuer} and {validity} are filled in when the proposal is drawn.
const COMMON: Line[] = [
  { title: 'Taxes', text: 'GST is charged as stated in the commercial offer. Payments are subject to tax deduction at source as applicable by law. {client} provides the TDS certificates on time.' },
  { title: 'Costs outside the fee', text: 'The costs listed as outside the fee in this proposal are payable by {client} at actuals. Statutory fees and other third-party charges are paid by {client} directly.' },
  { title: 'Information and access', text: '{client} provides the information, documents, site access and decisions needed for the services on time. {issuer} relies on this information as correct and complete.' },
  { title: 'Nature of services', text: '{issuer} provides advisory services with reasonable skill and care. Decisions of regulators, utilities, lenders, exchanges, vendors and buyers rest with those parties, and {issuer} does not guarantee them.' },
  { title: 'Confidentiality', text: "Each party keeps the other's confidential information confidential and uses it only for this engagement, during the term and for two years after it. Disclosure required by law, or to advisers for the purpose of this engagement, is permitted." },
  { title: 'Intellectual property', text: 'On payment of the fees due, {client} may use the deliverables for this project. {issuer} retains ownership of its methods, tools, templates and models.' },
  { title: 'Limitation of liability', text: "{issuer}'s total liability under this engagement is limited to the fees received from {client} under it. Neither party is liable for indirect or consequential loss, or loss of profit." },
  { title: 'Termination', text: "Either party may terminate the engagement by giving 15 days' written notice to the other. {client} shall pay for all services rendered up to the date of termination, including any fee earned up to that date." },
  { title: 'Force majeure', text: 'Neither party is liable for delay or failure caused by events beyond its reasonable control. Payment obligations for services already rendered are not excused.' },
  { title: 'Relationship and assignment', text: '{issuer} acts as an independent adviser and not as an agent, partner or employee of {client}. Neither party may assign this engagement without the other\'s written consent.' },
  { title: 'Governing law and disputes', text: 'This engagement is governed by the laws of India. The parties first try to settle any dispute amicably within 30 days of written notice. Failing that, the dispute is referred to a sole arbitrator under the Arbitration and Conciliation Act, 1996, with the seat at Noida and proceedings in English. Subject to this, the courts at Gautam Buddh Nagar (Noida), Uttar Pradesh, have exclusive jurisdiction.' },
  { title: 'Entire agreement and validity', text: 'This proposal, once accepted, is the entire agreement between the parties on its subject and can be changed only in writing signed by both. If any clause is held invalid, the rest continues in force. This proposal is valid for {validity} days from its date.' },
];
const EXIT: Line = { title: 'Termination / 15 days', text: "Either party may terminate by giving 15 days' written notice. {client} pays for all services rendered up to the date of termination." };

export const TYPES: PType[] = [
  {
    id: 'retainer',
    name: 'Retainer',
    line: 'A fee per month for a defined list of activities.',
    model: 'retainer',
    area: 'Retainers',
    blocks: [],
    kind: 'Techno-commercial proposal',
    engagement: 'Retainer engagement',
    terms: [
      { title: 'Term', text: 'The engagement runs for the retainer period stated in this proposal, from the date of acceptance. It may be extended by mutual written agreement.' },
      { title: 'Retainer', text: 'The retainer is payable in advance. {issuer} raises the invoice on the 1st of every month, payable within 7 days of the invoice date.' },
      ...COMMON,
    ],
    keyTerms: [{ title: 'Retainer / In advance', text: 'The retainer is payable in advance. {issuer} raises the invoice on the 1st of every month.' }, EXIT],
    intro: 'With reference to our discussions, we are pleased to submit our offer for a monthly retainer. The activities covered and the fee are set out below.',
    asks: ['Which retainer (or retainers)', 'Which units or plants it covers', 'The term in months and the start date', 'Who the proposal is addressed to, with the address'],
  },
  {
    id: 'trading',
    name: 'Power trading on a share of savings',
    line: 'We buy power on the exchange; our fee is a share of what is saved against the DISCOM tariff.',
    model: 'savings',
    blocks: ['IEX approvals', 'ABT metering and data loggers', 'Algo trading on IEX'],
    kind: 'Techno-commercial proposal',
    engagement: 'Power trading on a share of savings',
    terms: [
      { title: 'Term', text: 'The engagement starts on acceptance of this proposal. The years of the share of savings count from the first trade.' },
      { title: 'Savings and fee', text: 'Savings are measured each month against the landed DISCOM tariff applicable to {client}, with all charges and duties. The share of savings is invoiced monthly on reconciled savings, payable within 7 days of the invoice date.' },
      ...COMMON,
    ],
    keyTerms: [{ title: 'Fee / Share of savings', text: 'The fee is a share of what {client} saves against the DISCOM tariff, invoiced monthly on reconciled savings. No saving, no fee.' }, EXIT],
    intro: 'With reference to our discussions, we are pleased to submit our offer for buying power on the exchange for your units. Our fee is a share of the savings against the DISCOM tariff, so we are paid only when you save.',
    asks: ['The units, with state, DISCOM, voltage and contract demand of each', 'Monthly consumption, or 12 months of bills', 'The landed DISCOM tariff that savings are measured against', 'Whether ABT meters and open access approvals are already in place', 'Who the proposal is addressed to, with the address'],
  },
  {
    id: 're100',
    name: 'RE100 consultancy, by milestones',
    line: 'A roadmap to 100% renewable power and its delivery, paid as each milestone is reached.',
    model: 'milestone',
    blocks: ['PPA due diligence', 'RE100 roadmap', 'RfP, vendors and agreements', 'Open access approvals to power flow'],
    kind: 'Techno-commercial proposal',
    engagement: 'RE100 consultancy, by milestones',
    terms: [
      { title: 'Term', text: 'The engagement starts on acceptance of this proposal and runs until the stages in it are completed.' },
      { title: 'Fees on milestones', text: 'Each fee is invoiced when its milestone, as set out in the commercial offer, is reached, and is payable within 7 days of the invoice date.' },
      ...COMMON,
    ],
    keyTerms: [{ title: 'Fees / On milestones', text: 'Each stage is invoiced only when its milestone is reached.' }, EXIT],
    intro: 'With reference to our discussions, we are pleased to submit our offer to take your units to 100% renewable power. The work is set out in stages, and each stage is paid on its milestone.',
    asks: ['The units, with state and contract demand of each', 'Annual consumption and the current share of renewable power', 'Any offers or PPAs already in hand', 'The target year for RE100', 'Who the proposal is addressed to, with the address'],
  },
];

export const typeOf = (id: unknown) => TYPES.find((t) => t.id === id) ?? null;

// What must be true of a proposal of each type before it goes out.
export function typeErrors(type: PType, items: Item[]): string[] {
  const out: string[] = [];
  const fees = items.flatMap((it) => it.fees);
  if (type.model === 'retainer') {
    const monthly = fees.filter((f) => f.kind === 'fixed' && /month/i.test(f.basis));
    if (!monthly.length) out.push('A retainer needs a fee charged per month: add a retainer block.');
    if (monthly.some((f) => f.qty < 1)) out.push('The retainer term (number of months) is not set.');
    if (items.some((it) => (it.streams?.length ?? 0) + it.does.length < 2)) out.push('A retainer must list its activities: at least two work streams or "what we do" lines in each block.');
  }
  if (type.model === 'savings' && !fees.some((f) => f.kind === 'variable' && /saving/i.test(`${f.basis} ${f.description}`))) out.push('A trading proposal on this model needs the share-of-savings fee: add the "Algo trading on IEX" block.');
  if (type.model === 'milestone') {
    for (const it of items.filter((x) => x.fees.some((f) => f.kind === 'fixed'))) {
      if (!it.payment.length) out.push(`${it.title}: no payment milestones.`);
      // Milestones are written either as one line per fee ("with PO / on delivery: 50% / 50%") or one line per
      // milestone ("On report: 50%", "On signing: 50%"): each line, or all lines together, must come to 100%.
      const sums = it.payment.map((line) => [...line.matchAll(/(\d+(?:\.\d+)?)\s*%/g)].reduce((n, m) => n + Number(m[1]), 0)).filter((n) => n > 0);
      const total = sums.reduce((a, c) => a + c, 0);
      const fine = (n: number) => Math.abs(n - 100) < 0.01;
      if (sums.length && !sums.every(fine) && !fine(total)) out.push(`${it.title}: the payment milestones add up to ${sums.length === 1 ? sums[0] : total}%, not 100%.`);
    }
  }
  return out;
}
