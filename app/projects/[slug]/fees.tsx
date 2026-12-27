import { Cancel, Submit } from '../../client';
import { feesOf, type Invoice, KINDS, owed, rupees, schedule, totals } from '../../../lib/site-fees';
import { longDate } from '../../../lib/sites';
import { recordPayment, removeInvoice, saveFeeTerms, saveInvoice } from '../actions';
import { type Ctx, Empty, Ids } from './bits';

const month = (p: string) => new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${p}-01T00:00:00Z`));

function InvoiceForm({ c, i, start }: { c: Ctx; i?: Invoice; start?: Partial<Invoice> }) {
  const v = i ?? start ?? {};
  return (
    <form action={saveInvoice} className="grid" autoComplete="off"><Ids c={c} id={i?.id} />
      {v.period && <input type="hidden" name="period" value={v.period} />}
      <label>Invoice number<input name="no" required maxLength={40} defaultValue={i?.no} /></label>
      <label>Kind<select name="kind" defaultValue={v.kind ?? 'retainer'}>{Object.entries(KINDS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></label>
      <label>Invoice date<input type="date" name="date" required defaultValue={v.date} /></label>
      <label>Due date<input type="date" name="due" defaultValue={v.due} /></label>
      <label>Amount before GST, ₹<input name="amount" type="number" step="0.01" min="0" required defaultValue={v.amount} /></label>
      <label>GST, ₹<input name="gst" type="number" step="0.01" min="0" defaultValue={v.gst ?? 0} /></label>
      <label className="wide">What it is for<input name="what" maxLength={200} defaultValue={v.what} placeholder="Retainer for January 2027" /></label>
      <label className="wide">Note<input name="note" maxLength={300} defaultValue={i?.note} /></label>
      <div className="formacts"><Submit>{i ? 'Save invoice' : 'Record invoice'}</Submit><Cancel /></div>
    </form>
  );
}

// The Fees tab. The page shows it to admins only; this component gets nothing to draw for anyone else.
export function Fees({ c }: { c: Ctx }) {
  const f = feesOf(c.site, c.seat);
  if (!f) return <Empty>Fees are open to admins only.</Empty>;
  const t = totals(f, c.today), r = f.retainer, plan = schedule(r);
  return (
    <>
      <div className="ps-top"><h2>Fees</h2><span className="chip solid">Admins only</span></div>
      <p className="meta">Only admins see this tab. The project lead, the team and the client&rsquo;s people do not, and fee changes are not written in the project&rsquo;s log.</p>
      <div className="ps-tiles">
        <div className="glass ps-tile"><b>{rupees(t.billed)}</b><span>invoiced, with GST</span></div>
        <div className="glass ps-tile"><b>{rupees(t.received)}</b><span>received</span></div>
        <div className="glass ps-tile"><b>{rupees(t.tds)}</b><span>TDS deducted by the client</span></div>
        <div className={`glass ps-tile${t.owed ? '' : ''}`}><b>{rupees(t.owed)}</b><span>still due</span></div>
        <div className={`glass ps-tile${t.overdue.length ? ' bad' : ''}`}><b>{t.overdue.length}</b><span>overdue {t.overdue.length === 1 ? 'invoice' : 'invoices'}</span></div>
      </div>
      <section className="glass ps-box">
        <div className="ps-top"><h3>What was agreed</h3>
          <details name="ps-add">
            <summary className="btn sm">Change</summary>
            <form action={saveFeeTerms} className="grid" autoComplete="off"><Ids c={c} />
              <label className="wide">Fee terms, in words<textarea name="note" rows={4} maxLength={3000} defaultValue={f.note} /></label>
              <p className="meta wide">Retainer schedule: fill these in to see which invoices are due to be raised. Leave the monthly amount empty if there is no retainer.</p>
              <label>Monthly retainer before GST, ₹<input name="amount" type="number" step="0.01" min="0" defaultValue={r?.amount ?? ''} /></label>
              <label>GST, %<input name="gstPct" type="number" step="0.01" min="0" max="50" defaultValue={r?.gstPct ?? 18} /></label>
              <label>Date of the first invoice<input type="date" name="first" defaultValue={r?.first ?? c.site.start} /></label>
              <label>Number of monthly invoices<input name="count" type="number" min="1" max="120" defaultValue={r?.count ?? 12} /></label>
              <label>Day of the month for the later invoices<input name="day" type="number" min="1" max="31" defaultValue={r?.day ?? 1} /></label>
              <label>Days allowed for payment<input name="payDays" type="number" min="0" max="180" defaultValue={r?.payDays ?? 7} /></label>
              <div className="formacts"><Submit>Save fee terms</Submit><Cancel /></div>
            </form>
          </details>
        </div>
        {f.note ? <p className="ps-text">{f.note}</p> : <Empty>No fee terms written yet.</Empty>}
      </section>
      {r && (
        <section className="glass ps-box">
          <h3>Retainer schedule</h3>
          <p className="meta">{rupees(r.amount)} a month plus {r.gstPct}% GST, {r.count} invoices, payable within {r.payDays} days.</p>
          <div className="g-scroll"><table className="ps-table ps-grid">
            <thead><tr><th scope="col">Month</th><th scope="col">Invoice date</th><th scope="col">With GST</th><th scope="col">Due</th><th scope="col">Status</th><th scope="col"><span className="sr">Raise</span></th></tr></thead>
            <tbody>
              {plan.map((s) => {
                const inv = f.invoices.find((i) => i.kind === 'retainer' && i.period === s.period);
                return (
                  <tr key={s.period}>
                    <th scope="row">{month(s.period)}</th><td>{longDate(s.date)}</td><td>{rupees(s.amount + s.gst)}</td><td>{longDate(s.due)}</td>
                    <td>{inv ? <span className={`chip ${owed(inv) ? '' : 'good'}`}>{owed(inv) ? `Raised, ${inv.no}` : `Paid, ${inv.no}`}</span> : s.date <= c.today ? <span className="chip bad">Due to be raised</span> : <span className="chip">Coming</span>}</td>
                    <td>{!inv && s.date <= c.today && <details name="ps-add"><summary className="btn sm">Record it</summary><InvoiceForm c={c} start={{ kind: 'retainer', period: s.period, date: s.date, due: s.due, amount: s.amount, gst: s.gst, what: `Retainer for ${month(s.period)}` }} /></details>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        </section>
      )}
      <section className="glass ps-box">
        <div className="ps-top"><h3>Invoices</h3><details name="ps-add"><summary className="btn accent sm">Record an invoice</summary><InvoiceForm c={c} start={{ kind: 'success' }} /></details></div>
        {f.invoices.length ? (
          <ul className="ps-list">
            {[...f.invoices].sort((a, b) => b.date.localeCompare(a.date)).map((i) => {
              const due = owed(i), late = due > 0 && !!i.due && i.due < c.today;
              return (
                <li key={i.id} className="ps-act">
                  <b>{i.no}: {i.what || KINDS[i.kind]}</b>
                  <span className="meta">{KINDS[i.kind]}, {longDate(i.date)}, {rupees(i.amount)} plus GST {rupees(i.gst)} = {rupees(i.amount + i.gst)}{i.due ? `, due ${longDate(i.due)}` : ''}{i.paid ? `, received ${rupees(i.paid)} on ${longDate(i.paidOn)}` : ''}{i.tds ? `, TDS ${rupees(i.tds)}` : ''}{i.note ? `. ${i.note}` : ''}</span>
                  <span className={`chip ${due ? (late ? 'bad' : 'warn') : 'good'}`}>{due ? `${late ? 'Overdue' : 'Due'}: ${rupees(due)}` : 'Paid'}</span>
                  <span className="acts">
                    <details name={`fi-${i.id}`}>
                      <summary className="btn sm">Record payment</summary>
                      <form action={recordPayment} className="grid" autoComplete="off"><Ids c={c} id={i.id} />
                        <label>Received so far, ₹<input name="paid" type="number" step="0.01" min="0" defaultValue={i.paid || ''} /></label>
                        <label>TDS deducted by the client, ₹<input name="tds" type="number" step="0.01" min="0" defaultValue={i.tds || ''} /></label>
                        <label>Date received<input type="date" name="paidOn" defaultValue={i.paidOn || c.today} /></label>
                        <div className="formacts"><Submit>Save payment</Submit><Cancel /></div>
                      </form>
                    </details>
                    <details name={`fi-${i.id}`}><summary className="btn sm ghost">Change</summary><InvoiceForm c={c} i={i} /></details>
                    <details name={`fi-${i.id}`}>
                      <summary className="btn sm ghost">Remove</summary>
                      <form action={removeInvoice} className="stack"><Ids c={c} id={i.id} />
                        <p className="meta">Remove invoice {i.no} and what was recorded as received against it? This cannot be undone.</p>
                        <div className="formacts"><Submit className="btn danger" busy="Removing…">Remove invoice</Submit><Cancel /></div>
                      </form>
                    </details>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : <Empty>No invoices recorded yet.</Empty>}
      </section>
    </>
  );
}
