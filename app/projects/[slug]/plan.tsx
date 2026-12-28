import Link from 'next/link';
import { Cancel, Submit } from '../../client';
import { actState, clashOf, loadOf, longDate, monthOf, runs, slipOf, span as spanOf, type Activity } from '../../../lib/sites';
import { markDate, removeAct, removeDate, removeStream, saveAct, saveDate, saveStream, setBaseline } from '../actions';
import { Bin, Pen, when } from './bits';
import { ActChip, type Ctx, Empty, Ids, link, Meter, pct, span, TONE } from './bits';

// The form for one activity. The lead sets everything; the activity's owner reports progress and notes.
export function ActForm({ c, a, streamId }: { c: Ctx; a?: Activity; streamId?: string }) {
  const lead = runs(c.seat);
  return (
    <form action={saveAct} className="grid" autoComplete="off">
      <Ids c={c} id={a?.id} />
      {lead ? (
        <>
          <label className="wide">Activity<input name="title" required minLength={3} maxLength={200} defaultValue={a?.title} /></label>
          <label>Work stream
            <select name="streamId" required defaultValue={a?.streamId ?? streamId ?? ''}>
              <option value="" disabled>Choose a work stream</option>
              {c.site.streams.map((s) => <option key={s.id} value={s.id}>{s.no}. {s.title}</option>)}
            </select>
          </label>
          <label>Owner
            <select name="ownerId" defaultValue={a?.ownerId ?? ''}>
              <option value="">No owner yet</option>
              {c.people.filter((u) => u.active || u.id === a?.ownerId).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </label>
          <label>Starts<input type="date" name="start" defaultValue={a?.start} /></label>
          <label>Ends<input type="date" name="end" defaultValue={a?.end} /></label>
          <label className="wide">Starts after, if it has to wait for another activity
            <select name="afterId" defaultValue={a?.afterId ?? ''}>
              <option value="">Nothing: it can start on its own</option>
              {c.site.acts.filter((x) => x.id !== a?.id).map((x) => <option key={x.id} value={x.id}>{x.title.slice(0, 90)}</option>)}
            </select>
          </label>
        </>
      ) : <p className="meta wide">{a?.title}</p>}
      <label>Progress, percent<input type="number" name="progress" min={0} max={100} step={5} defaultValue={a ? pct(c.site, a) : 0} /></label>
      <label className="ps-tick"><input type="checkbox" name="auto" defaultChecked={a ? a.auto : true} /> Work out progress from its tasks</label>
      <label className="wide">Notes<textarea name="note" rows={2} maxLength={2000} defaultValue={a?.note} /></label>
      <div className="formacts"><Submit>{a ? 'Save activity' : 'Add activity'}</Submit><Cancel /></div>
    </form>
  );
}
// How an activity stands against the baseline and against the activity it waits for.
export function ActFlags({ c, a }: { c: Ctx; a: Activity }) {
  const slip = slipOf(a), clash = clashOf(c.site, a);
  const after = a.afterId ? c.site.acts.find((x) => x.id === a.afterId) : undefined;
  return (
    <>
      {slip !== null && slip !== 0 && <span className={`chip ${slip > 0 ? 'bad' : 'good'}`}>{slip > 0 ? `Slipped ${slip} ${slip === 1 ? 'day' : 'days'}` : `${-slip} ${slip === -1 ? 'day' : 'days'} ahead of baseline`}</span>}
      {clash && <span className="chip warn">Starts before {clash.title.slice(0, 50)} ends</span>}
      {after && !clash && <span className="meta">after {after.title.slice(0, 60)}</span>}
    </>
  );
}
// One activity as a line of a listing: what, who, when, how it stands, how far.
export const ActHead = () => <div className="ps-row ps-rowhead" aria-hidden="true"><span>Activity</span><span>Owner</span><span>Dates</span><span>Status</span><span>Progress</span><span /></div>;
export function ActCells({ c, a }: { c: Ctx; a: Activity }) {
  const st = actState(c.site, a, c.today), p = pct(c.site, a);
  const n = c.site.tasks.filter((t) => t.actId === a.id && t.status === 'open').length;
  return (
    <>
      <b>{a.title}</b>
      <span className="c-owner">{a.ownerId ? c.name(a.ownerId) : <i>No owner yet</i>}</span>
      <span className="c-dates">{a.start ? span(a) : <i>Not set</i>}</span>
      <span className="c-state"><ActChip s={st} /><ActFlags c={c} a={a} />{n > 0 && <span className="meta">{n} open {n === 1 ? 'task' : 'tasks'}</span>}</span>
      <span className="c-prog"><Meter value={p} tone={TONE[st]} /><span className="ps-pct">{p}%</span></span>
      {a.note && <p className="ps-note">{a.note}</p>}
    </>
  );
}
// The pen opens the activity's form under its line; the lead also gets the bin.
export function ActEdit({ c, a, open }: { c: Ctx; a: Activity; open: boolean }) {
  const lead = runs(c.seat);
  const what = lead ? (a.start ? 'Change' : 'Set dates') : 'Report progress';
  return (
    <span className="acts">
      <details name={`pa-${a.id}`} open={open || undefined}>
        <summary className="iconbtn" title={what} aria-label={`${what}: ${a.title}`}><Pen /></summary>
        <ActForm c={c} a={a} />
      </details>
      {lead && <ActRemove c={c} a={a} />}
    </span>
  );
}
export function ActRemove({ c, a }: { c: Ctx; a: Activity }) {
  return (
    <details name={`pa-${a.id}`}>
      <summary className="iconbtn" title="Remove" aria-label={`Remove: ${a.title}`}><Bin /></summary>
      <form action={removeAct} className="stack">
        <Ids c={c} id={a.id} />
        <p className="meta">Remove this activity from the plan? Its tasks stay under the work stream.</p>
        <div className="formacts"><Submit className="btn danger" busy="Removing…">Remove activity</Submit><Cancel /></div>
      </form>
    </details>
  );
}

function Gantt({ c, open }: { c: Ctx; open: string }) {
  const { site, today } = c;
  const g = spanOf(site);
  const now = today >= g.from && today <= g.to ? g.at(today) : -1;
  return (
    <div className="glass ps-gantt" role="figure" aria-label={`Gantt chart, ${longDate(g.from)} to ${longDate(g.to)}`}>
      <div className="g-scroll">
        <div className="g-inner" style={{ minWidth: `${230 + g.months.length * 44}px` }}>
          <div className="g-row g-head">
            <div className="g-name">Activity</div>
            <div className="g-track">{g.months.map((m, i) => <span key={m.key} style={{ flex: m.days }} title={m.label}>{i === 0 || m.key.endsWith('-01') ? m.label : m.label.split(' ')[0]}</span>)}</div>
          </div>
          <div className="g-body">
            <div className="g-grid" aria-hidden="true">{g.months.map((m) => <span key={m.key} style={{ flex: m.days }} />)}</div>
            {now >= 0 && <div className="g-now" style={{ left: `calc(var(--g-name) + (100% - var(--g-name)) * ${now / 100})` }} title={`Today, ${longDate(today)}`}><b>Today</b></div>}
            <div className="g-row g-keys">
              <div className="g-name">Key dates</div>
              <div className="g-track">
                {[...site.dates].sort((a, b) => a.date.localeCompare(b.date)).map((d) => (
                  <span key={d.id} className={`g-key${d.doneAt ? ' done' : d.date < today ? ' late' : ''}${g.at(d.date) > 72 ? ' left' : ''}`} style={{ left: `${g.at(d.date)}%` }} title={`${d.title}, ${longDate(d.date)}${d.doneAt ? ', met' : d.date < today ? ', missed' : ''}`}>
                    <i aria-hidden="true" /><em>{d.title}</em>
                  </span>
                ))}
              </div>
            </div>
            {site.streams.map((s) => (
              <div key={s.id} className="g-group">
                <div className="g-row g-stream">
                  <div className="g-name"><Link href={link(site, { tab: `s-${s.id}` })}>{s.no}. {s.title}</Link></div>
                  <div className="g-track" />
                </div>
                {site.acts.filter((a) => a.streamId === s.id).map((a) => {
                  const st = actState(site, a, today);
                  const p = pct(site, a);
                  return (
                    <div key={a.id} className={`g-row${open === a.id ? ' on' : ''}`}>
                      <div className="g-name"><Link href={`${link(site, { tab: 'plan', act: a.id })}#a-${a.id}`} title={a.title}>{a.title}</Link></div>
                      <div className="g-track">
                        {a.base && (a.base.start !== a.start || a.base.end !== a.end) && <span className="g-base" style={{ left: `${g.at(a.base.start)}%`, width: `${g.width(a.base.start, a.base.end)}%` }} title={`Baseline: ${longDate(a.base.start)} to ${longDate(a.base.end)}`} />}
                        {a.start ? (
                          <Link href={`${link(site, { tab: 'plan', act: a.id })}#a-${a.id}`} className={`g-bar ${TONE[st]}`} style={{ left: `${g.at(a.start)}%`, width: `${g.width(a.start, a.end)}%` }} title={`${a.title}: ${span(a)}, ${p}% done${a.ownerId ? `, ${c.name(a.ownerId)}` : ''}`}>
                            <i style={{ width: `${p}%` }} />{g.width(a.start, a.end) >= 4 && <b>{p}%</b>}
                          </Link>
                        ) : <span className="g-none">No dates yet</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
      <p className="g-legend"><span className="k go" /> Under way <span className="k good" /> Done <span className="k bad" /> Late <span className="k" /> Not started <span className="kd" /> Key date <span className="kb" /> Baseline, where the dates have moved</p>
    </div>
  );
}

function Calendar({ c, month }: { c: Ctx; month: string }) {
  const { site, today } = c;
  const cal = monthOf(site, month, today);
  const mark = { key: 'Key date', start: 'Starts', end: 'Ends', task: 'Task due' } as const;
  return (
    <div className="glass ps-cal">
      <div className="cal-top">
        <Link className="btn sm" href={link(site, { tab: 'plan', view: 'calendar', m: cal.prev })}>Earlier</Link>
        <h3>{cal.label}</h3>
        <Link className="btn sm" href={link(site, { tab: 'plan', view: 'calendar', m: cal.next })}>Later</Link>
      </div>
      <div className="cal-grid" role="table" aria-label={`Calendar for ${cal.label}`}>
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="cal-day" role="columnheader">{d}</div>)}
        {cal.cells.map((cell, i) => (
          <div key={i} role="cell" className={`cal-cell${cell.date ? '' : ' off'}${cell.date === today ? ' today' : ''}`}>
            {cell.date && <span className="cal-n">{cell.n}</span>}
            {cell.items.slice(0, 4).map((x) => (
              <Link key={`${x.kind}${x.id}`} className={`cal-item ${x.kind}${x.done ? ' done' : x.late ? ' late' : ''}`} title={`${mark[x.kind]}: ${x.title}`}
                href={x.kind === 'task' ? link(site, { tab: 'tasks', task: x.id, show: x.done ? 'closed' : '' }) : x.kind === 'key' ? `${link(site, { tab: 'plan' })}#keys` : `${link(site, { tab: 'plan', act: x.id })}#a-${x.id}`}>
                <b>{mark[x.kind]}</b> {x.title}
              </Link>
            ))}
            {cell.items.length > 4 && <span className="cal-more">and {cell.items.length - 4} more</span>}
          </div>
        ))}
      </div>
      {!cal.count && <Empty>Nothing is dated in {cal.label}.</Empty>}
    </div>
  );
}

function Heat({ c }: { c: Ctx }) {
  const map = loadOf(c.site, c.people.filter((u) => u.active), c.today);
  const short = (d: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
  if (!map.rows.length) return <Empty>Add the project team under People to see who is loaded when.</Empty>;
  return (
    <div className="glass ps-heat">
      <p className="meta">Each square counts a person&rsquo;s open tasks due that week plus the activities they own that run in it. Darker means more.</p>
      <div className="g-scroll">
        <table>
          <thead>
            <tr><th scope="col">Person</th>{map.cols.map((w) => <th key={w.from} scope="col">{short(w.from)}</th>)}<th scope="col">Late</th><th scope="col">No date</th></tr>
          </thead>
          <tbody>
            {map.rows.map((r) => (
              <tr key={r.person.id}>
                <th scope="row">{r.person.name}</th>
                {r.cells.map((cell, i) => (
                  <td key={i} className={`h${cell.n ? Math.min(4, Math.ceil((4 * cell.n) / map.top)) : 0}`} title={`Week of ${short(map.cols[i].from)}: ${cell.tasks} ${cell.tasks === 1 ? 'task' : 'tasks'} due, ${cell.acts} ${cell.acts === 1 ? 'activity' : 'activities'} running`}>{cell.n || ''}</td>
                ))}
                <td className={r.late ? 'hbad' : ''}>{r.late || ''}</td>
                <td>{r.undated || ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Plan({ c, view, month, open }: { c: Ctx; view: string; month: string; open: string }) {
  const { site, today } = c;
  const lead = runs(c.seat);
  const views = [['gantt', 'Gantt chart'], ['calendar', 'Calendar'], ['heat', 'Heat map']] as const;
  return (
    <>
      <div className="ps-top">
        <h2>Plan</h2>
        <nav className="seg" aria-label="Plan views">
          {views.map(([key, label]) => <Link key={key} href={link(site, { tab: 'plan', view: key === 'gantt' ? '' : key })} aria-current={view === key ? 'page' : undefined}>{label}</Link>)}
        </nav>
      </div>
      {view === 'calendar' ? <Calendar c={c} month={month} /> : view === 'heat' ? <Heat c={c} /> : <Gantt c={c} open={open} />}
      <div className="ps-top ps-baseline">
        <p className="meta">{site.baseAt ? `Baseline set on ${when(site.baseAt)} by ${c.name(site.baseById ?? '')}. Dates changed since then show as slippage.` : 'No baseline yet. Once the dates are agreed, set the baseline so later changes show as slippage.'}</p>
        {lead && (
          <details name="ps-add">
            <summary className="btn sm">{site.baseAt ? 'Set a new baseline' : 'Set baseline'}</summary>
            <form action={setBaseline} className="stack"><Ids c={c} />
              <p className="meta">Freeze today&rsquo;s planned dates as the baseline?{site.baseAt ? ' This replaces the earlier baseline, and the slippage shown so far is cleared.' : ''}</p>
              <div className="formacts"><Submit busy="Saving…">{site.baseAt ? 'Replace the baseline' : 'Set the baseline'}</Submit><Cancel /></div>
            </form>
          </details>
        )}
      </div>

      <section className="glass ps-box" id="keys">
        <div className="ps-top"><h3>Key dates</h3>
          {lead && (
            <details name="ps-add">
              <summary className="btn sm">Add key date</summary>
              <form action={saveDate} className="grid" autoComplete="off">
                <Ids c={c} />
                <label className="wide">What happens<input name="title" required minLength={3} maxLength={120} placeholder="EPC contract awarded" /></label>
                <label>Date<input type="date" name="date" required /></label>
                <label>Work stream
                  <select name="streamId" defaultValue=""><option value="">Whole project</option>{site.streams.map((s) => <option key={s.id} value={s.id}>{s.no}. {s.title}</option>)}</select>
                </label>
                <div className="formacts"><Submit>Add key date</Submit><Cancel /></div>
              </form>
            </details>
          )}
        </div>
        {site.dates.length ? (
          <ul className="ps-list">
            {[...site.dates].sort((a, b) => a.date.localeCompare(b.date)).map((d) => (
              <li key={d.id}>
                <span className="ps-when">{longDate(d.date)}</span>
                <b>{d.title}</b>
                <span className={`chip ${d.doneAt ? 'good' : d.date < today ? 'bad' : ''}`}>{d.doneAt ? 'Met' : d.date < today ? 'Missed' : 'Coming'}</span>
                {d.streamId && <span className="meta">{site.streams.find((s) => s.id === d.streamId)?.title}</span>}
                {lead && (
                  <span className="acts">
                    <form action={markDate}><Ids c={c} id={d.id} /><input type="hidden" name="done" value={d.doneAt ? '0' : '1'} /><Submit className="btn sm" busy="Saving…">{d.doneAt ? 'Reopen' : 'Mark as met'}</Submit></form>
                    <details name={`kd-${d.id}`}>
                      <summary className="btn sm ghost">Change</summary>
                      <form action={saveDate} className="grid" autoComplete="off">
                        <Ids c={c} id={d.id} />
                        <label className="wide">What happens<input name="title" required minLength={3} maxLength={120} defaultValue={d.title} /></label>
                        <label>Date<input type="date" name="date" required defaultValue={d.date} /></label>
                        <label>Work stream
                          <select name="streamId" defaultValue={d.streamId}><option value="">Whole project</option>{site.streams.map((s) => <option key={s.id} value={s.id}>{s.no}. {s.title}</option>)}</select>
                        </label>
                        <div className="formacts"><Submit>Save key date</Submit><Cancel /></div>
                      </form>
                    </details>
                    <details name={`kd-${d.id}`}>
                      <summary className="btn sm ghost">Remove</summary>
                      <form action={removeDate} className="stack"><Ids c={c} id={d.id} />
                        <p className="meta">Remove this key date from the plan?</p>
                        <div className="formacts"><Submit className="btn danger" busy="Removing…">Remove key date</Submit><Cancel /></div>
                      </form>
                    </details>
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : <Empty>No key dates yet.</Empty>}
      </section>

      <section className="glass ps-box">
        <div className="ps-top"><h3>Activities</h3>
          {lead && (
            <span className="acts">
              <details name="ps-add"><summary className="btn sm">Add activity</summary><ActForm c={c} /></details>
              <details name="ps-add">
                <summary className="btn sm">Add work stream</summary>
                <form action={saveStream} className="grid" autoComplete="off">
                  <Ids c={c} />
                  <label className="wide">Work stream<input name="title" required minLength={3} maxLength={80} /></label>
                  <label>Part of the contract, if any<input name="part" maxLength={2} placeholder="A" /></label>
                  <div className="formacts"><Submit>Add work stream</Submit><Cancel /></div>
                </form>
              </details>
            </span>
          )}
        </div>
        {site.acts.length > 0 && <ActHead />}
        {site.streams.map((s) => {
          const acts = site.acts.filter((a) => a.streamId === s.id);
          return (
            <div key={s.id} className="ps-group">
              <h4><Link href={link(site, { tab: `s-${s.id}` })}>{s.no}. {s.title}</Link> <span className="ps-count">{acts.length}</span>
                {lead && !acts.length && !site.tasks.some((t) => t.streamId === s.id) && (
                  <details name={`st-${s.id}`}>
                    <summary className="btn sm ghost">Remove</summary>
                    <form action={removeStream} className="stack"><Ids c={c} id={s.id} />
                      <p className="meta">Remove this empty work stream?</p>
                      <div className="formacts"><Submit className="btn danger" busy="Removing…">Remove work stream</Submit><Cancel /></div>
                    </form>
                  </details>
                )}
              </h4>
              {acts.length ? (
                <ul className="ps-list ps-rows">
                  {acts.map((a) => {
                    const mine = lead || a.ownerId === c.me.id;
                    return (
                      <li key={a.id} id={`a-${a.id}`} className={`ps-row${open === a.id ? ' on' : ''}`}>
                        <ActCells c={c} a={a} />
                        {mine && <ActEdit c={c} a={a} open={open === a.id} />}
                      </li>
                    );
                  })}
                </ul>
              ) : <Empty>No activities in this work stream yet.</Empty>}
            </div>
          );
        })}
        {!site.streams.length && <Empty>{lead ? 'Start with Add work stream, then add its activities.' : 'The project lead has not set up the plan yet.'}</Empty>}
      </section>
    </>
  );
}
