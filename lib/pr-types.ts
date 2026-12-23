import type { Item } from './proposals';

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
  intro: string;
  asks: string[]; // what the writer needs from the person before drafting
};

export const TYPES: PType[] = [
  {
    id: 'retainer',
    name: 'Retainer',
    line: 'A fee per month for a defined list of activities.',
    model: 'retainer',
    area: 'Retainers',
    blocks: [],
    kind: 'Retainer proposal',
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
    if (items.some((it) => it.does.length < 2)) out.push('A retainer must list its activities: at least two "what we do" lines in each block.');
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
