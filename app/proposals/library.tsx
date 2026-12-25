'use client';
import { useState } from 'react';
import type { Block, Fee } from '../../lib/proposals';
import { parseStreams, streamsText } from '../../lib/pr-text';
import { deleteBlock, saveBlock } from './actions';

const AREAS = ['Open access & IEX trading', 'Solar & BESS', 'Energy audit & heat', 'Advisory & ESG', 'Retainers'];
const inr = (n: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(n);
const feeText = (f: Fee) => (f.kind === 'free' ? 'Free of cost' : f.kind === 'variable' ? `${f.rateText} (${f.basis.toLowerCase()})` : f.rate ? `₹${inr(f.rate)} ${f.basis.toLowerCase()}` : 'Set a fee');
const blank = (area: string): Block => ({ id: '', area, title: '', timing: '', does: [''], receives: '', fees: [{ kind: 'fixed', description: '', basis: 'Lump sum', qty: 1, rate: 0, rateText: '', amountText: '' }], payment: [], included: [], actuals: [], clientGives: [], sort: 0 });

// The block library: admins add, change and delete the standard stages; everyone else reads them.
export function Library({ initial, admin }: { initial: Block[]; admin: boolean }) {
  const [list, setList] = useState(initial);
  const [open, setOpen] = useState<string>('');
  const areas = [...AREAS, ...new Set(list.map((b) => b.area).filter((a) => !AREAS.includes(a)))];
  return (
    <div className="pr-libpage">
      {areas.map((area) => (
        <section key={area} className="glass pr-card">
          <h2>{area}</h2>
          <ul className="pr-blocks">
            {list.filter((b) => b.area === area).map((b) => (
              <li key={b.id}>
                {open === b.id ? (
                  <BlockForm block={b} admin={admin} areas={areas} close={() => setOpen('')}
                    saved={(nb) => { setList((l) => l.map((x) => (x.id === b.id ? nb : x))); setOpen(''); }}
                    deleted={() => { setList((l) => l.filter((x) => x.id !== b.id)); setOpen(''); }} />
                ) : (
                  <button type="button" className="pr-blockrow" onClick={() => setOpen(b.id)} aria-expanded="false">
                    <b>{b.title}</b>
                    <span>{b.timing}</span>
                    <span className={b.fees.some((f) => f.kind === 'fixed' && !f.rate) ? 'unset' : ''}>{b.fees.length ? b.fees.map(feeText).join(' + ') : 'Included'}</span>
                    <span className="pr-open">{admin ? 'Change' : 'Read'}</span>
                  </button>
                )}
              </li>
            ))}
            {admin && open === `new:${area}` && (
              <li><BlockForm block={blank(area)} admin areas={areas} close={() => setOpen('')} saved={(nb) => { setList((l) => [...l, nb]); setOpen(''); }} deleted={() => setOpen('')} /></li>
            )}
          </ul>
          {admin && open !== `new:${area}` && <button type="button" className="btn sm" onClick={() => setOpen(`new:${area}`)}>Add a block to {area}</button>}
        </section>
      ))}
    </div>
  );
}

const linesOf = (v: string) => v.split('\n');
function BlockForm({ block, admin, areas, close, saved, deleted }: { block: Block; admin: boolean; areas: string[]; close: () => void; saved: (b: Block) => void; deleted: () => void }) {
  const [b, setB] = useState(block);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState(false);
  const [ws, setWs] = useState(() => streamsText(block.streams));
  const set = (patch: Partial<Block>) => setB((x) => ({ ...x, ...patch }));
  const setFee = (k: number, patch: Partial<Fee>) => set({ fees: b.fees.map((f, j) => (j === k ? { ...f, ...patch } : f)) });
  const submit = async () => {
    setBusy(true);
    const res = await saveBlock(b as unknown as Record<string, unknown>);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    const clean = (v: string[]) => v.map((s) => s.trim()).filter(Boolean);
    saved({ ...b, id: res.id ?? b.id, does: clean(b.does), payment: clean(b.payment), included: clean(b.included), actuals: clean(b.actuals), clientGives: clean(b.clientGives) });
  };
  const remove = async () => {
    setBusy(true);
    const res = await deleteBlock(b.id);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    deleted();
  };
  return (
    <form className="pr-blockform" onSubmit={(e) => { e.preventDefault(); if (admin) void submit(); }}>
      <fieldset disabled={!admin || busy}>
        <div className="pr-grid3">
          <label>Title<input value={b.title} onChange={(e) => set({ title: e.target.value })} required minLength={2} autoFocus /></label>
          <label>Timing<input value={b.timing} onChange={(e) => set({ timing: e.target.value })} /></label>
          <label>Area<select value={b.area} onChange={(e) => set({ area: e.target.value })}>{areas.map((a) => <option key={a}>{a}</option>)}</select></label>
        </div>
        <label>Opening sentence on the scope page (optional)<textarea rows={2} value={b.lead ?? ''} onChange={(e) => set({ lead: e.target.value })} /></label>
        <label>Work streams: a title on its own line, then its points, each starting with a dash (optional)
          <textarea className="pr-ws" rows={6} value={ws} placeholder={'Debt syndication\n- Preparation of a bankable DPR with a financial model.\n- Filing of the loan application with lenders.'} onChange={(e) => { setWs(e.target.value); set({ streams: parseStreams(e.target.value) }); }} />
        </label>
        <label>Scope lines (one a line; **Heading.** makes each a card)<textarea rows={5} value={b.does.join('\n')} onChange={(e) => set({ does: linesOf(e.target.value) })} /></label>
        <label>Summary for the cover (what the client gets)<textarea rows={2} value={b.receives} onChange={(e) => set({ receives: e.target.value })} /></label>
        <p className="pr-label">Default fees</p>
        {b.fees.map((f, k) => (
          <div key={k} className="pr-fee">
            <select aria-label="Kind of fee" value={f.kind} onChange={(e) => setFee(k, { kind: e.target.value as Fee['kind'], basis: e.target.value === 'free' ? 'Free of cost' : e.target.value === 'variable' ? 'Share of savings' : 'Lump sum' })}>
              <option value="fixed">Fixed</option><option value="free">Free of cost</option><option value="variable">Share or rate</option>
            </select>
            <input className="pr-desc" aria-label="Fee description" value={f.description} onChange={(e) => setFee(k, { description: e.target.value })} placeholder="What the fee is for" />
            {f.kind === 'fixed' && <>
              <input aria-label="Basis" value={f.basis} onChange={(e) => setFee(k, { basis: e.target.value })} />
              <input type="number" min={0} step="any" aria-label="Quantity" value={f.qty} onChange={(e) => setFee(k, { qty: Number(e.target.value) })} />
              <input type="number" min={0} step="any" aria-label="Rate in rupees" placeholder="Set a fee" value={f.rate || ''} onChange={(e) => setFee(k, { rate: Number(e.target.value) })} />
            </>}
            {f.kind === 'variable' && <>
              <input aria-label="Basis" value={f.basis} onChange={(e) => setFee(k, { basis: e.target.value })} />
              <input aria-label="Rate" value={f.rateText} onChange={(e) => setFee(k, { rateText: e.target.value })} placeholder="35% · 25% · 15%" />
              <input aria-label="Amount" value={f.amountText} onChange={(e) => setFee(k, { amountText: e.target.value })} placeholder="As per savings" />
            </>}
            {admin && <button type="button" className="btn ghost sm" onClick={() => set({ fees: b.fees.filter((_, j) => j !== k) })} aria-label="Remove this fee">✕</button>}
          </div>
        ))}
        {admin && <button type="button" className="btn sm" onClick={() => set({ fees: [...b.fees, { kind: 'fixed', description: '', basis: 'Lump sum', qty: 1, rate: 0, rateText: '', amountText: '' }] })}>Add a fee line</button>}
        <label>Payment milestones (“milestone: share”, one a line)<textarea rows={2} value={b.payment.join('\n')} onChange={(e) => set({ payment: linesOf(e.target.value) })} /></label>
        <div className="pr-grid2">
          <label>Included in the fee<textarea rows={3} value={b.included.join('\n')} onChange={(e) => set({ included: linesOf(e.target.value) })} /></label>
          <label>Borne by the client at actuals<textarea rows={3} value={b.actuals.join('\n')} onChange={(e) => set({ actuals: linesOf(e.target.value) })} /></label>
        </div>
        <label>The client shares or provides<textarea rows={2} value={b.clientGives.join('\n')} onChange={(e) => set({ clientGives: linesOf(e.target.value) })} /></label>
      </fieldset>
      {error && <p className="notice bad" role="alert">{error}</p>}
      {asking ? (
        <div className="pr-confirm" role="alertdialog" aria-label="Delete this block?">
          <p>Delete “{b.title}” from the library? Proposals already made keep their copy.</p>
          <button type="button" className="btn danger sm" onClick={remove} disabled={busy}>{busy ? 'Deleting…' : 'Delete'}</button>
          <button type="button" className="btn ghost sm" onClick={() => setAsking(false)}>Cancel</button>
        </div>
      ) : (
        <div className="pr-actions">
          {admin && <button className="btn accent" disabled={busy}>{busy ? 'Saving…' : 'Save block'}</button>}
          <button type="button" className="btn ghost" onClick={close}>{admin ? 'Cancel' : 'Close'}</button>
          {admin && b.id && <button type="button" className="btn ghost danger-text" onClick={() => setAsking(true)}>Delete block</button>}
        </div>
      )}
    </form>
  );
}
