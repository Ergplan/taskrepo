'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Block, Fee, Item, Line, Proposal, Stat } from '../../lib/proposals';
import { deleteProposal, draftWithClaude, makeTasks, newVersion, saveProposal } from './actions';

// The proposal editor. Everything saves by itself a moment after you stop typing; the downloads save first.
const AREAS = ['Open access & IEX trading', 'Solar & BESS', 'Energy audit & heat', 'Advisory & ESG', 'Retainers'];
const inr = (n: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(n);
const amount = (f: Fee) => (f.kind === 'fixed' ? Math.round(f.qty * f.rate * 100) / 100 : 0);
const itemOf = (b: Block): Item => {
  const { sort: _s, id, ...rest } = b;
  return { ...structuredClone(rest), blockId: id };
};
const blankFee = (): Fee => ({ kind: 'fixed', description: '', basis: 'Lump sum', qty: 1, rate: 0, rateText: '', amountText: '' });
const BASES = ['Lump sum', 'Per state', 'Per site', 'Per unit', 'Per factory', 'Per plant', 'Per MW DC per year', 'Per month', 'Per year', 'Per connection', 'Per project'];

type Who = { id: string; name: string };
type Props = {
  initial: Proposal;
  issuers: { id: string; short: string; legal: string }[];
  library: Block[];
  people: Who[];
  me: { id: string; admin: boolean };
  claude: boolean;
  versions: { id: string; version: number; status: string }[];
  tasks: { id: string; title: string; open: boolean }[];
};

export function Editor({ initial, issuers, library, people, me, claude, versions, tasks }: Props) {
  const router = useRouter();
  const [p, setP] = useState(initial);
  const [state, setState] = useState<'saved' | 'waiting' | 'saving' | 'error'>('saved');
  const [error, setError] = useState('');
  const latest = useRef(p);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef<Promise<boolean> | null>(null);

  const save = useCallback(async (): Promise<boolean> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (inflight.current) await inflight.current;
    const sent = latest.current;
    setState('saving');
    inflight.current = (async () => {
      const res = await saveProposal(sent as unknown as Record<string, unknown>).catch(() => ({ ok: false as const, error: 'No connection. Your changes are kept here; they save when you are back online.' }));
      inflight.current = null;
      if (!res.ok) {
        setState('error');
        setError(res.error);
        return false;
      }
      setError('');
      setState(latest.current === sent ? 'saved' : 'waiting');
      return true;
    })();
    return inflight.current;
  }, []);

  const change = (patch: Partial<Proposal> | ((x: Proposal) => Proposal)) => {
    setP((old) => {
      const next = typeof patch === 'function' ? patch(old) : { ...old, ...patch };
      latest.current = next;
      return next;
    });
    setState('waiting');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 900);
  };

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (timer.current || inflight.current) e.preventDefault();
    };
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, []);

  const items = p.items;
  const setItem = (i: number, patch: Partial<Item>) => change((x) => ({ ...x, items: x.items.map((it, k) => (k === i ? { ...it, ...patch } : it)) }));
  const ticked = new Set(items.map((it) => it.blockId));
  const [asking, setAsking] = useState<{ kind: 'untick' | 'remove'; index: number } | null>(null);
  const tick = (b: Block, on: boolean) => {
    if (on) {
      // Ticked blocks keep the library's order among themselves.
      const order = library.map((l) => l.id);
      change((x) => {
        const next = [...x.items, itemOf(b)];
        const pos = (it: Item) => (order.includes(it.blockId) ? order.indexOf(it.blockId) : 1e6 + x.items.indexOf(it));
        return { ...x, items: next.sort((a, c) => pos(a) - pos(c)) };
      });
    } else setAsking({ kind: 'untick', index: items.findIndex((it) => it.blockId === b.id) });
  };
  const removeItem = (i: number) => {
    change((x) => ({ ...x, items: x.items.filter((_, k) => k !== i) }));
    setAsking(null);
  };
  const move = (i: number, by: number) => change((x) => {
    const next = [...x.items];
    const [it] = next.splice(i, 1);
    next.splice(i + by, 0, it);
    return { ...x, items: next };
  });

  // Totals and fee numbers, as in the Word file.
  let no = 0;
  const numbers = items.map((it) => it.fees.map(() => ++no));
  const subtotal = items.reduce((s, it) => s + it.fees.reduce((t, f) => t + amount(f), 0), 0);
  const gst = Math.round(subtotal * p.gst) / 100;
  const unpriced = items.reduce((n, it) => n + it.fees.filter((f) => f.kind === 'fixed' && !f.rate).length, 0);

  const download = async (kind: 'docx' | 'pdf') => {
    if (!(await save())) return;
    if (kind === 'docx') location.href = `/api/proposals/${p.id}/docx`;
    else window.open(`/api/proposals/${p.id}/pdf`, '_blank');
  };

  // Claude drafting
  const [notes, setNotes] = useState('');
  const [drafting, setDrafting] = useState(false);
  const [draftMsg, setDraftMsg] = useState('');
  const draft = async () => {
    if (!(await save())) return;
    setDrafting(true);
    setDraftMsg('');
    const res = await draftWithClaude(p.id, notes).catch(() => ({ ok: false as const, error: 'No connection. Try again.' }));
    setDrafting(false);
    if (!res.ok) return setDraftMsg(res.error);
    const d = res.draft;
    change((x) => ({ ...x, title: d.title || x.title, titleTail: d.titleTail, summary: d.summary || x.summary, intro: d.intro || x.intro, background: d.background || x.background, stats: d.stats.length ? d.stats : x.stats }));
    setDraftMsg('Claude filled in the title, summary, opening and background. Read them over and change what you like.');
  };

  // Delete, new version, tasks
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState('');
  const remove = async () => {
    setBusy('delete');
    const res = await deleteProposal(p.id);
    setBusy('');
    if (!res.ok) return setError(res.error);
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    router.push('/proposals');
  };
  const version = async () => {
    if (!(await save())) return;
    setBusy('version');
    const res = await newVersion(p.id);
    setBusy('');
    if (!res.ok || !res.id) return setError(res.ok ? 'That did not work.' : res.error);
    router.push(`/proposals/${res.id}`);
  };
  const [taskForm, setTaskForm] = useState(false);
  const [assignee, setAssignee] = useState(me.id);
  const [due, setDue] = useState('');
  const toTasks = async () => {
    if (!(await save())) return;
    setBusy('tasks');
    const res = await makeTasks(p.id, assignee, due);
    setBusy('');
    if (!res.ok) return setError(res.error);
    setTaskForm(false);
    router.refresh();
  };

  const status = { saved: 'All changes saved', waiting: 'Changes not saved yet', saving: 'Saving…', error: 'Not saved' }[state];
  return (
    <div className="pr pr-edit">
      <p className="pr-back"><Link href={`/proposals?client=${encodeURIComponent(p.client)}`}>← Proposals for {p.client}</Link></p>

      <header className="glass pr-bar">
        <div className="pr-id">
          <span className="pr-ref">{p.ref} · v{p.version}</span>
          <b>{p.client}</b>
          <span className={`pr-saved ${state}`} role="status" aria-live="polite">{status}</span>
        </div>
        <div className="pr-barrow">
          <label>Status
            <select value={p.status} onChange={(e) => change({ status: e.target.value as Proposal['status'] })}>
              <option value="draft">Draft</option><option value="sent">Sent</option><option value="accepted">Accepted</option><option value="lost">Lost</option>
            </select>
          </label>
          <label>Letterhead
            <select value={p.issuerId} onChange={(e) => change({ issuerId: e.target.value })}>
              {issuers.map((i) => <option key={i.id} value={i.id}>{i.legal}</option>)}
            </select>
          </label>
          {versions.length > 1 && (
            <label>Version
              <select value={p.id} onChange={(e) => router.push(`/proposals/${e.target.value}`)}>
                {versions.map((v) => <option key={v.id} value={v.id}>v{v.version} · {v.status}</option>)}
              </select>
            </label>
          )}
        </div>
        <div className="pr-barrow">
          <button type="button" className="btn primary" onClick={() => download('docx')} disabled={!items.length}>Download Word</button>
          <button type="button" className="btn" onClick={() => download('pdf')} disabled={!items.length}>Download PDF</button>
          <button type="button" className="btn" onClick={version} disabled={!!busy}>{busy === 'version' ? 'Copying…' : 'New version'}</button>
          {p.status === 'accepted' && <button type="button" className="btn go" onClick={() => setTaskForm(true)} disabled={!items.length}>Make tasks</button>}
          {(p.createdById === me.id || me.admin) && <button type="button" className="btn ghost" onClick={() => setConfirmDelete(true)}>Delete</button>}
        </div>
        {error && <p className="notice bad" role="alert">{error}</p>}
        {confirmDelete && (
          <div className="pr-confirm" role="alertdialog" aria-label="Delete this proposal?">
            <p>Delete version {p.version} of this proposal? It cannot be brought back.</p>
            <button type="button" className="btn danger sm" onClick={remove} disabled={busy === 'delete'}>{busy === 'delete' ? 'Deleting…' : 'Delete'}</button>
            <button type="button" className="btn ghost sm" onClick={() => setConfirmDelete(false)}>Cancel</button>
          </div>
        )}
        {taskForm && (
          <div className="pr-confirm pr-taskform" role="dialog" aria-label="Make tasks">
            <p>Make {items.length} {items.length === 1 ? 'task' : 'tasks'} under {p.client}, one for each stage, with its scope lines as the checklist.</p>
            <label>For<select value={assignee} onChange={(e) => setAssignee(e.target.value)}>{people.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
            <label>Due (optional)<input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
            <button type="button" className="btn accent sm" onClick={toTasks} disabled={busy === 'tasks'}>{busy === 'tasks' ? 'Making…' : `Make ${items.length} tasks`}</button>
            <button type="button" className="btn ghost sm" onClick={() => setTaskForm(false)}>Cancel</button>
          </div>
        )}
        {tasks.length > 0 && (
          <p className="pr-tasks">Tasks from this proposal: {tasks.map((t, i) => <span key={t.id}>{i ? ', ' : ''}<Link href={`/?task=${t.id}`}>{t.title}</Link>{t.open ? '' : ' (closed)'}</span>)}</p>
        )}
      </header>

      <div className="pr-cols">
        <aside className="glass pr-lib" aria-label="Scope blocks">
          <h2>Scope blocks</h2>
          <p className="pr-hint">Tick to add a stage; untick to take it out. <Link href="/proposals/blocks">Block library</Link></p>
          {[...AREAS, ...new Set(library.map((b) => b.area).filter((a) => !AREAS.includes(a)))].map((area) => {
            const list = library.filter((b) => b.area === area);
            if (!list.length) return null;
            return (
              <fieldset key={area}>
                <legend>{area}</legend>
                {list.map((b) => (
                  <label key={b.id} className="pr-tick">
                    <input type="checkbox" checked={ticked.has(b.id)} onChange={(e) => tick(b, e.target.checked)} />
                    <span><b>{b.title}</b><small>{b.timing}</small></span>
                  </label>
                ))}
              </fieldset>
            );
          })}
        </aside>

        <div className="pr-main">
          {asking && items[asking.index] && (
            <div className="glass pr-confirm" role="alertdialog" aria-label="Take this stage out?">
              <p>Take “{items[asking.index].title}” out of the proposal? Changes you made to it here are lost.</p>
              <button type="button" className="btn danger sm" onClick={() => removeItem(asking.index)}>Take it out</button>
              <button type="button" className="btn ghost sm" onClick={() => setAsking(null)}>Cancel</button>
            </div>
          )}

          <section className="glass pr-card">
            <h2>Opening</h2>
            <div className="pr-grid2">
              <label>To<input value={p.toName} onChange={(e) => change({ toName: e.target.value })} placeholder="M/s Client Ltd." /></label>
              <label>Date<input type="date" value={p.date} onChange={(e) => change({ date: e.target.value })} /></label>
            </div>
            <label>Address<textarea rows={2} value={p.toAddress} onChange={(e) => change({ toAddress: e.target.value })} placeholder="One line per address line" /></label>
            <div className="pr-grid2">
              <label>Kind of proposal<input value={p.kind} onChange={(e) => change({ kind: e.target.value })} /></label>
              <label>Validity (days)<input type="number" min={1} max={365} value={p.validity} onChange={(e) => change({ validity: Number(e.target.value) })} /></label>
            </div>
            <label>Title<input value={p.title} onChange={(e) => change({ title: e.target.value })} /></label>
            <label>Title, second part (in the letterhead colour)<input value={p.titleTail} onChange={(e) => change({ titleTail: e.target.value })} placeholder="The outcome, e.g. From savings analysis to power flow." /></label>
            <label>Summary under the title<textarea rows={2} value={p.summary} onChange={(e) => change({ summary: e.target.value })} /></label>
            <fieldset className="pr-stats">
              <legend>Key figures (up to 4, optional)</legend>
              {[0, 1, 2, 3].map((k) => {
                const s: Stat = p.stats[k] ?? { label: '', value: '', note: '' };
                const set = (patch: Partial<Stat>) => change((x) => {
                  const stats = [...x.stats];
                  while (stats.length <= k) stats.push({ label: '', value: '', note: '' });
                  stats[k] = { ...stats[k], ...patch };
                  return { ...x, stats };
                });
                return (
                  <div key={k} className="pr-stat">
                    <input aria-label={`Figure ${k + 1} label`} placeholder="Label" value={s.label} onChange={(e) => set({ label: e.target.value })} />
                    <input aria-label={`Figure ${k + 1} value`} placeholder="Value" value={s.value} onChange={(e) => set({ value: e.target.value })} />
                    <input aria-label={`Figure ${k + 1} note`} placeholder="Note" value={s.note} onChange={(e) => set({ note: e.target.value })} />
                  </div>
                );
              })}
            </fieldset>
            <div className="pr-grid2">
              <label>Salutation<input value={p.salutation} onChange={(e) => change({ salutation: e.target.value })} /></label>
            </div>
            <label>Opening paragraph<textarea rows={3} value={p.intro} onChange={(e) => change({ intro: e.target.value })} /></label>
            <label>Background (section 1; leave empty to leave it out)<textarea rows={4} value={p.background} onChange={(e) => change({ background: e.target.value })} /></label>
            {claude && (
              <div className="pr-claude">
                <label>Notes for Claude: what you know about the client — units, contract demand, bills, savings found, what they asked for
                  <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="4 units, 18,300 kVA; ₹52.96 cr energy charges a year; savings analysis showed ₹7.27 cr a year…" />
                </label>
                <button type="button" className="btn" onClick={draft} disabled={drafting}>{drafting ? 'Claude is writing…' : 'Draft the opening with Claude'}</button>
                {draftMsg && <p className="pr-hint" role="status">{draftMsg}</p>}
              </div>
            )}
          </section>

          <section className="pr-stages" aria-label="Scope of work">
            <h2 className="pr-h">Scope of work · {items.length} {items.length === 1 ? 'stage' : 'stages'}</h2>
            {!items.length && <p className="glass pr-empty">Tick blocks on the left to add the stages of work.</p>}
            {items.map((it, i) => (
              <Stage key={`${it.blockId}-${i}`} it={it} i={i} last={i === items.length - 1} numbers={numbers[i]}
                set={(patch) => setItem(i, patch)} move={(by) => move(i, by)} remove={() => setAsking({ kind: 'remove', index: i })} />
            ))}
          </section>

          <section className="glass pr-card pr-total" aria-label="Totals">
            <h2>Fees</h2>
            <dl>
              <dt>Total of fixed fees</dt><dd>₹{inr(subtotal)}</dd>
              <dt><label className="pr-inline">GST <input type="number" min={0} max={100} step="0.5" value={p.gst} onChange={(e) => change({ gst: Number(e.target.value) })} aria-label="GST percent" /> %</label></dt><dd>₹{inr(gst)}</dd>
              <dt><b>Total with GST</b></dt><dd><b>₹{inr(subtotal + gst)}</b></dd>
            </dl>
            {unpriced > 0 && <p className="notice bad">{unpriced} fixed {unpriced === 1 ? 'fee has' : 'fees have'} no rate yet. Set them in the stages above, or the proposal shows “To be confirmed”.</p>}
          </section>

          <section className="glass pr-card">
            <h2>Why us and terms</h2>
            <Lines label="Why us (a heading and a sentence each)" value={p.why} set={(why) => change({ why })} />
            <Lines label="Terms ({client} is replaced with the client's name)" value={p.terms} set={(terms) => change({ terms })} />
            <p className="pr-hint">The client&rsquo;s responsibilities, payment terms, timeline, what is included and what is at actuals are put together from the stages. Validity is added at the end.</p>
          </section>
        </div>
      </div>
    </div>
  );
}

const linesOf = (v: string) => v.split('\n');
function Stage({ it, i, last, numbers, set, move, remove }: { it: Item; i: number; last: boolean; numbers: number[]; set: (p: Partial<Item>) => void; move: (by: number) => void; remove: () => void }) {
  const setFee = (k: number, patch: Partial<Fee>) => set({ fees: it.fees.map((f, j) => (j === k ? { ...f, ...patch } : f)) });
  return (
    <article className="glass pr-card pr-stage">
      <header>
        <span className="pr-no">Stage {i + 1}</span>
        <span className="pr-area">{it.area}</span>
        <div className="pr-move">
          <button type="button" className="btn ghost sm" onClick={() => move(-1)} disabled={i === 0} aria-label="Move up">↑</button>
          <button type="button" className="btn ghost sm" onClick={() => move(1)} disabled={last} aria-label="Move down">↓</button>
          <button type="button" className="btn ghost sm" onClick={remove}>Take out</button>
        </div>
      </header>
      <div className="pr-grid2">
        <label>Stage title<input value={it.title} onChange={(e) => set({ title: e.target.value })} /></label>
        <label>Timing<input value={it.timing} onChange={(e) => set({ timing: e.target.value })} placeholder="Weeks 2–6" /></label>
      </div>
      <label>What we do (one point a line; start with **Heading.** to number the points)<textarea rows={Math.min(10, Math.max(3, it.does.length + 1))} value={it.does.join('\n')} onChange={(e) => set({ does: linesOf(e.target.value) })} /></label>
      <label>What the client receives<textarea rows={2} value={it.receives} onChange={(e) => set({ receives: e.target.value })} /></label>
      <div className="pr-fees">
        <p className="pr-label">Fees</p>
        {it.fees.map((f, k) => (
          <div key={k} className="pr-fee">
            <span className="pr-feeno">Item {numbers[k]}</span>
            <select aria-label="Kind of fee" value={f.kind} onChange={(e) => setFee(k, { kind: e.target.value as Fee['kind'], basis: e.target.value === 'free' ? 'Free of cost' : e.target.value === 'variable' ? 'Share of savings' : f.basis === 'Free of cost' ? 'Lump sum' : f.basis })}>
              <option value="fixed">Fixed</option><option value="free">Free of cost</option><option value="variable">Share or rate</option>
            </select>
            <input className="pr-desc" aria-label="Fee description" value={f.description} onChange={(e) => setFee(k, { description: e.target.value })} placeholder="What the fee is for" />
            {f.kind === 'fixed' && (
              <>
                <input list="pr-bases" aria-label="Basis" value={f.basis} onChange={(e) => setFee(k, { basis: e.target.value })} />
                <input type="number" min={0} step="any" aria-label="Quantity" value={f.qty} onChange={(e) => setFee(k, { qty: Number(e.target.value) })} />
                <input type="number" min={0} step="any" aria-label="Rate in rupees" className={f.rate ? '' : 'unset'} placeholder="Set a fee" value={f.rate || ''} onChange={(e) => setFee(k, { rate: Number(e.target.value) })} />
                <span className="pr-amt">₹{inr(amount(f))}</span>
              </>
            )}
            {f.kind === 'variable' && (
              <>
                <input aria-label="Basis" value={f.basis} onChange={(e) => setFee(k, { basis: e.target.value })} />
                <input aria-label="Rate" value={f.rateText} onChange={(e) => setFee(k, { rateText: e.target.value })} placeholder="35% · 25% · 15%" />
                <input aria-label="Amount" value={f.amountText} onChange={(e) => setFee(k, { amountText: e.target.value })} placeholder="As per savings" />
              </>
            )}
            {f.kind === 'free' && <span className="pr-amt">Nil</span>}
            <button type="button" className="btn ghost sm" onClick={() => set({ fees: it.fees.filter((_, j) => j !== k) })} aria-label={`Remove fee item ${numbers[k]}`}>✕</button>
          </div>
        ))}
        <button type="button" className="btn sm" onClick={() => set({ fees: [...it.fees, blankFee()] })}>Add a fee line</button>
        {!it.fees.length && <span className="pr-hint"> No fee: the stage shows “Included”.</span>}
        <datalist id="pr-bases">{BASES.map((b) => <option key={b} value={b} />)}</datalist>
      </div>
      <details className="pr-more">
        <summary>Payment, inclusions and what the client gives</summary>
        <label>Payment milestones (one a line, “milestone: share”)<textarea rows={2} value={it.payment.join('\n')} onChange={(e) => set({ payment: linesOf(e.target.value) })} /></label>
        <div className="pr-grid2">
          <label>Included in the fee<textarea rows={3} value={it.included.join('\n')} onChange={(e) => set({ included: linesOf(e.target.value) })} /></label>
          <label>Borne by the client at actuals<textarea rows={3} value={it.actuals.join('\n')} onChange={(e) => set({ actuals: linesOf(e.target.value) })} /></label>
        </div>
        <label>The client shares or provides<textarea rows={2} value={it.clientGives.join('\n')} onChange={(e) => set({ clientGives: linesOf(e.target.value) })} /></label>
      </details>
    </article>
  );
}

export function Lines({ label, value, set }: { label: string; value: Line[]; set: (v: Line[]) => void }) {
  return (
    <fieldset className="pr-lines">
      <legend>{label}</legend>
      {value.map((l, k) => (
        <div key={k} className="pr-line">
          <input aria-label="Heading" value={l.title} onChange={(e) => set(value.map((x, j) => (j === k ? { ...x, title: e.target.value } : x)))} placeholder="Heading" />
          <textarea aria-label="Text" rows={2} value={l.text} onChange={(e) => set(value.map((x, j) => (j === k ? { ...x, text: e.target.value } : x)))} />
          <button type="button" className="btn ghost sm" onClick={() => set(value.filter((_, j) => j !== k))} aria-label={`Remove ${l.title || 'line'}`}>✕</button>
        </div>
      ))}
      <button type="button" className="btn sm" onClick={() => set([...value, { title: '', text: '' }])}>Add</button>
    </fieldset>
  );
}
