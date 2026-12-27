import { randomBytes } from 'node:crypto';
import type { State, User } from './data';
import { addMonths, clean, dayNo, dayOf, isDate, on, Refused, type Seat, type Site } from './sites';

// Fees of a project: what was agreed, the retainer's invoice schedule, and the invoices raised and paid.
// Admins only. Nothing here is shown to the project lead, the team or the client, every change checks the seat, and
// fee changes are kept out of the project's log, which everyone on the project reads.

const newId = () => randomBytes(6).toString('hex');
export type Invoice = {
  id: string; no: string; date: string; kind: 'retainer' | 'success' | 'expenses' | 'other'; what: string; period: string; // period: YYYY-MM for a retainer invoice
  amount: number; gst: number; due: string; paid: number; tds: number; paidOn: string; note: string; byId: string; at: number;
};
export type Retainer = { amount: number; gstPct: number; first: string; count: number; day: number; payDays: number };
export type Fees = { note: string; retainer?: Retainer; invoices: Invoice[] };
export const KINDS = { retainer: 'Retainer', success: 'Success fee', expenses: 'Expenses at actuals', other: 'Other' } as const;
export const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

const admin = (seat: Seat) => { if (seat !== 'admin') throw new Refused('Only an admin can see or change fees.'); };
export const feesOf = (site: Site, seat: Seat): Fees | null => (seat === 'admin' ? ((site as Site & { fees?: Fees }).fees ?? { note: '', invoices: [] }) : null);
const mine = (site: Site) => { const s = site as Site & { fees?: Fees }; s.fees ??= { note: '', invoices: [] }; return s.fees; };

const money = (v: unknown, what: string, max = 1e11) => {
  const n = Number(String(v ?? '').replace(/[,\s₹]/g, ''));
  if (String(v ?? '').trim() === '' || !Number.isFinite(n) || n < 0 || n > max) throw new Refused(`${what} must be an amount in rupees.`);
  return Math.round(n * 100) / 100;
};
const whole = (v: unknown, what: string, min: number, max: number) => {
  const n = Number(String(v ?? '').trim());
  if (!Number.isInteger(n) || n < min || n > max) throw new Refused(`${what} must be a whole number from ${min} to ${max}.`);
  return n;
};
const date = (v: unknown, what: string, need = true) => {
  const s = String(v ?? '').trim();
  if (!s && !need) return '';
  if (!isDate(s)) throw new Refused(`${what} is not a date.`);
  return s;
};

// The retainer's invoices as agreed: the first on its own date, the rest on a fixed day of each following month.
export function schedule(r: Retainer | undefined) {
  if (!r) return [];
  return Array.from({ length: r.count }, (_, i) => {
    let d = r.first;
    if (i > 0) {
      const month = addMonths(`${r.first.slice(0, 7)}-01`, i);
      const last = dayNo(addMonths(month, 1)) - dayNo(month);
      d = `${month.slice(0, 7)}-${String(Math.min(r.day, last)).padStart(2, '0')}`;
    }
    return { date: d, period: d.slice(0, 7), amount: r.amount, gst: Math.round(r.amount * r.gstPct) / 100, due: dayOf(dayNo(d) + r.payDays) };
  });
}
export const owed = (i: Invoice) => Math.max(0, Math.round((i.amount + i.gst - i.paid - i.tds) * 100) / 100);
export function totals(f: Fees, today: string) {
  const sum = (pick: (i: Invoice) => number) => f.invoices.reduce((s, i) => s + pick(i), 0);
  return {
    billed: sum((i) => i.amount + i.gst), received: sum((i) => i.paid), tds: sum((i) => i.tds), owed: sum(owed),
    overdue: f.invoices.filter((i) => owed(i) > 0 && i.due && i.due < today),
    toRaise: schedule(f.retainer).filter((s) => s.date <= today && !f.invoices.some((i) => i.kind === 'retainer' && i.period === s.period)),
  };
}

export const saveTerms = (id: string, me: User, state: State, raw: Record<string, unknown>) => on(id, me, state, (site, seat) => {
  admin(seat);
  const f = mine(site);
  f.note = String(raw.note ?? '').replace(/\r/g, '').trim().slice(0, 3000);
  if (String(raw.amount ?? '').trim() === '') delete f.retainer; // an empty amount means there is no retainer to schedule
  else f.retainer = { amount: money(raw.amount, 'The monthly retainer'), gstPct: Number(money(raw.gstPct, 'The GST rate', 50)), first: date(raw.first, 'The first invoice date'), count: whole(raw.count, 'The number of invoices', 1, 120), day: whole(raw.day, 'The invoice day of the month', 1, 31), payDays: whole(raw.payDays, 'The days allowed for payment', 0, 180) };
});
export const saveInvoice = (id: string, me: User, state: State, raw: Record<string, unknown>) => on(id, me, state, (site, seat) => {
  admin(seat);
  const f = mine(site);
  const have = f.invoices.find((i) => i.id === raw.id);
  const no = clean(raw.no, 40);
  if (no.length < 1) throw new Refused('Give the invoice number.');
  if (f.invoices.some((i) => i !== have && i.no.toLowerCase() === no.toLowerCase())) throw new Refused('This project already has an invoice with that number.');
  const kind = (Object.keys(KINDS) as Invoice['kind'][]).find((k) => k === raw.kind) ?? 'other';
  const when = date(raw.date, 'The invoice date');
  const due = date(raw.due, 'The due date', false);
  if (due && due < when) throw new Refused('The due date is before the invoice date.');
  const fields = { no, kind, date: when, due, what: clean(raw.what, 200), period: kind === 'retainer' ? (/^\d{4}-\d{2}$/.test(String(raw.period ?? '')) ? String(raw.period) : when.slice(0, 7)) : '', amount: money(raw.amount, 'The amount before GST'), gst: money(raw.gst || 0, 'The GST'), note: clean(raw.note, 300) };
  if (fields.amount <= 0) throw new Refused('Give the amount before GST.');
  if (kind === 'retainer' && f.invoices.some((i) => i !== have && i.kind === 'retainer' && i.period === fields.period)) throw new Refused('A retainer invoice for that month is already here.');
  if (have) {
    if (have.paid + have.tds > fields.amount + fields.gst + 0.005) throw new Refused('More than this has already been recorded as received against the invoice.');
    Object.assign(have, fields);
  } else {
    if (f.invoices.length >= 1000) throw new Refused('This project has reached 1,000 invoices.');
    f.invoices.push({ id: newId(), ...fields, paid: 0, tds: 0, paidOn: '', byId: me.id, at: Date.now() });
  }
  return no;
});
// What has come in against an invoice so far: the money received and the tax the client deducted at source.
export const recordPayment = (id: string, me: User, state: State, raw: Record<string, unknown>) => on(id, me, state, (site, seat) => {
  admin(seat);
  const i = mine(site).invoices.find((x) => x.id === raw.id);
  if (!i) throw new Refused('That invoice no longer exists.');
  const paid = money(raw.paid || 0, 'The amount received'), tds = money(raw.tds || 0, 'The TDS');
  if (paid + tds > i.amount + i.gst + 0.005) throw new Refused(`That is more than the invoice: ${rupees(i.amount + i.gst)} with GST.`);
  const paidOn = date(raw.paidOn, 'The date received', paid > 0);
  Object.assign(i, { paid, tds, paidOn });
  return i;
});
export const removeInvoice = (id: string, me: User, state: State, invoiceId: string) => on(id, me, state, (site, seat) => {
  admin(seat);
  const f = mine(site);
  const i = f.invoices.find((x) => x.id === invoiceId);
  if (!i) throw new Refused('That invoice no longer exists.');
  f.invoices = f.invoices.filter((x) => x !== i);
});
