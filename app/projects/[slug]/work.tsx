import Link from 'next/link';
import { Cancel, Submit } from '../../client';
import { actState, longDate, runs, works, type Stream, type STask } from '../../../lib/sites';
import { addTask, closeTask, commentTask, removeTask, reopenTask, saveStream, saveTask } from '../actions';
import { ActChip, type Ctx, dueChip, Empty, Ids, link, Meter, pct, span, TONE, when } from './bits';
import { FileRows, Tables, UploadBox } from './files';
import { ActFlags, ActForm, ActRemove } from './plan';
import { filesOf } from '../../../lib/site-files';

// Where a task belongs: a whole work stream ("s:id") or one of its activities ("a:id"). The action reads this one field.
function WhereField({ c, t, streamId }: { c: Ctx; t?: STask; streamId?: string }) {
  return (
    <label>Belongs to
      <select name="where" required defaultValue={t ? (t.actId ? `a:${t.actId}` : `s:${t.streamId}`) : streamId ? `s:${streamId}` : ''}>
        <option value="" disabled>Choose a work stream or activity</option>
        {c.site.streams.map((s) => (
          <optgroup key={s.id} label={`${s.no}. ${s.title}`}>
            <option value={`s:${s.id}`}>{s.no}. {s.title}, whole work stream</option>
            {c.site.acts.filter((a) => a.streamId === s.id).map((a) => <option key={a.id} value={`a:${a.id}`}>{a.title}</option>)}
          </optgroup>
        ))}
      </select>
    </label>
  );
}
function TaskFields({ c, t, streamId }: { c: Ctx; t?: STask; streamId?: string }) {
  return (
    <>
      <label className="wide">What needs doing<input name="title" required minLength={3} maxLength={200} defaultValue={t?.title} /></label>
      <label className="wide">Details<textarea name="details" rows={3} maxLength={4000} defaultValue={t?.details} /></label>
      <label>For
        <select name="assigneeId" required defaultValue={t?.assigneeId ?? ''}>
          <option value="" disabled>Choose a person</option>
          {c.people.filter((u) => u.active || u.id === t?.assigneeId).map((u) => <option key={u.id} value={u.id}>{u.name}{u.id === c.me.id ? ' (me)' : ''}{u.active ? '' : ' (deactivated)'}</option>)}
        </select>
      </label>
      <WhereField c={c} t={t} streamId={streamId} />
      <label>Priority
        <select name="priority" defaultValue={t?.priority ?? 'normal'}><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select>
      </label>
      <label>Due<input type="date" name="due" defaultValue={t?.due} /></label>
    </>
  );
}
export function NewTask({ c, streamId }: { c: Ctx; streamId?: string }) {
  if (!works(c.seat)) return null;
  if (!c.site.streams.length) return null;
  return (
    <details name="ps-add">
      <summary className="btn accent sm">Add task</summary>
      <form action={addTask} className="grid" autoComplete="off">
        <Ids c={c} />
        <TaskFields c={c} streamId={streamId} />
        <div className="formacts"><Submit busy="Adding…">Add task</Submit><Cancel /></div>
      </form>
    </details>
  );
}

function TaskRow({ c, t, open }: { c: Ctx; t: STask; open: boolean }) {
  const { site, me, seat } = c;
  const act = site.acts.find((a) => a.id === t.actId);
  const stream = site.streams.find((s) => s.id === t.streamId);
  const can = runs(seat) || (works(seat) && (t.assigneeId === me.id || t.createdById === me.id));
  const isOpen = t.status === 'open';
  return (
    <li id={`t-${t.id}`} className={`ps-task${open ? ' on' : ''}`}>
      <details open={open || undefined}>
        <summary>
          <b>{t.title}</b>
          <span className="ps-chips">
            <span className={`chip${t.assigneeId === me.id ? ' go' : ''}`}>{t.assigneeId === me.id ? 'You' : c.name(t.assigneeId)}</span>
            {dueChip(t, c.today)}
            {t.priority === 'high' && isOpen && <span className="chip solid">High</span>}
            {t.comments.length > 0 && <span className="chip">{t.comments.length} {t.comments.length === 1 ? 'comment' : 'comments'}</span>}
          </span>
        </summary>
        <div className="ps-open">
          <p className="meta">{stream ? `${stream.no}. ${stream.title}` : ''}{act ? `, ${act.title}` : ''}. Given by {c.name(t.createdById)} on {when(t.createdAt)}.</p>
          {t.details && <p className="ps-text">{t.details}</p>}
          {t.update && <blockquote className="ps-update">{t.update}<footer>{isOpen ? 'Earlier update' : 'Closing update'} from {c.name(t.closedById) || 'the team'}{t.closedAt ? `, ${when(t.closedAt)}` : ''}</footer></blockquote>}
          {t.comments.length > 0 && (
            <ul className="ps-comments">
              {t.comments.map((x) => <li key={x.id}><b>{c.name(x.byId)}</b> <small>{when(x.at)}</small><p>{x.text}</p></li>)}
            </ul>
          )}
          <FileRows c={c} files={filesOf(site, seat).filter((f) => f.taskId === t.id)} none="" />
          <div className="acts">
            {works(seat) && (
              <details name={`ta-${t.id}`}>
                <summary className="btn sm">Attach files</summary>
                <UploadBox c={c} taskId={t.id} />
              </details>
            )}
            {isOpen && can && (
              <details name={`ta-${t.id}`}>
                <summary className="btn sm">Close with update</summary>
                <form action={closeTask} className="stack"><Ids c={c} id={t.id} />
                  <label>What was done<textarea name="update" rows={3} required minLength={3} maxLength={4000} placeholder="Share the outcome, links or numbers the project team should know" /></label>
                  <div className="formacts"><Submit busy="Closing…">Close task</Submit><Cancel /></div>
                </form>
              </details>
            )}
            {isOpen && can && (
              <details name={`ta-${t.id}`}>
                <summary className="btn sm">Change details</summary>
                <form action={saveTask} className="grid" autoComplete="off"><Ids c={c} id={t.id} />
                  <TaskFields c={c} t={t} />
                  <div className="formacts"><Submit>Save changes</Submit><Cancel /></div>
                </form>
              </details>
            )}
            {!isOpen && can && <form action={reopenTask}><Ids c={c} id={t.id} /><Submit className="btn sm" busy="Reopening…">Reopen</Submit></form>}
            <details name={`ta-${t.id}`}>
              <summary className="btn sm">Comment</summary>
              <form action={commentTask} className="stack"><Ids c={c} id={t.id} />
                <label>Comment<textarea name="text" rows={2} required maxLength={2000} /></label>
                <div className="formacts"><Submit busy="Sending…">Add comment</Submit><Cancel /></div>
              </form>
            </details>
            {runs(seat) && (
              <details name={`ta-${t.id}`}>
                <summary className="btn sm ghost">Delete</summary>
                <form action={removeTask} className="stack"><Ids c={c} id={t.id} back={link(site, { tab: 'tasks' })} />
                  <p className="meta">Delete this task and its comments? This cannot be undone.</p>
                  <div className="formacts"><Submit className="btn danger" busy="Deleting…">Delete task</Submit><Cancel /></div>
                </form>
              </details>
            )}
          </div>
        </div>
      </details>
    </li>
  );
}
const order = (a: STask, b: STask) => (a.due || '9999').localeCompare(b.due || '9999') || a.createdAt - b.createdAt;

export function TaskList({ c, tasks, open, none }: { c: Ctx; tasks: STask[]; open: string; none: string }) {
  if (!tasks.length) return <Empty>{none}</Empty>;
  return <ul className="ps-tasks">{[...tasks].sort(order).map((t) => <TaskRow key={t.id} c={c} t={t} open={open === t.id} />)}</ul>;
}

export function Tasks({ c, show, open }: { c: Ctx; show: string; open: string }) {
  const { site, me } = c;
  const all = site.tasks;
  const picked = all.find((t) => t.id === open);
  // A task opened from a link is shown whatever the filter says.
  const mode = picked && show === '' ? (picked.status === 'closed' ? 'closed' : '') : show;
  const list = all.filter((t) => (mode === 'closed' ? t.status === 'closed' : mode === 'mine' ? t.status === 'open' && t.assigneeId === me.id : mode === 'late' ? t.status === 'open' && !!t.due && t.due < c.today : t.status === 'open'));
  const counts = { '': all.filter((t) => t.status === 'open').length, mine: all.filter((t) => t.status === 'open' && t.assigneeId === me.id).length, late: all.filter((t) => t.status === 'open' && t.due && t.due < c.today).length, closed: all.filter((t) => t.status === 'closed').length };
  const tabs = [['', 'Open'], ['mine', 'Mine'], ['late', 'Late'], ['closed', 'Closed']] as const;
  return (
    <>
      <div className="ps-top">
        <h2>Tasks</h2>
        <nav className="seg" aria-label="Which tasks">
          {tabs.map(([key, label]) => <Link key={key} href={link(site, { tab: 'tasks', show: key })} aria-current={mode === key ? 'page' : undefined}>{label} <span>{counts[key]}</span></Link>)}
        </nav>
        <NewTask c={c} />
      </div>
      {site.streams.map((s) => {
        const mine = list.filter((t) => t.streamId === s.id);
        if (!mine.length) return null;
        return (
          <section key={s.id} className="glass ps-box">
            <h3><Link href={link(site, { tab: `s-${s.id}` })}>{s.no}. {s.title}</Link></h3>
            <TaskList c={c} tasks={mine} open={open} none="" />
          </section>
        );
      })}
      {!list.length && <Empty>{mode === 'closed' ? 'No closed tasks yet.' : mode === 'mine' ? 'You have no open tasks on this project.' : mode === 'late' ? 'Nothing is late.' : works(c.seat) ? 'No open tasks. Press Add task to give one.' : 'No open tasks.'}</Empty>}
    </>
  );
}

// One work stream: what it covers, its activities, key dates and tasks.
export function StreamTab({ c, s, open, act }: { c: Ctx; s: Stream; open: string; act: string }) {
  const { site, today } = c;
  const lead = runs(c.seat);
  const acts = site.acts.filter((a) => a.streamId === s.id);
  const dates = site.dates.filter((d) => d.streamId === s.id).sort((a, b) => a.date.localeCompare(b.date));
  const tasks = site.tasks.filter((t) => t.streamId === s.id);
  const openTasks = tasks.filter((t) => t.status === 'open');
  const done = acts.length ? Math.round(acts.reduce((n, a) => n + pct(site, a), 0) / acts.length) : 0;
  return (
    <>
      <div className="ps-top">
        <div>
          <p className="ps-over">Work stream {s.no}{s.part ? `, part ${s.part} of the contract` : ''}</p>
          <h2>{s.title}</h2>
        </div>
        <span className="ps-big">{done}%<small>done</small></span>
      </div>
      <section className="glass ps-box">
        <div className="ps-top"><h3>Notes and detailing</h3>
          {lead && (
            <details name="ps-add">
              <summary className="btn sm">Change</summary>
              <form action={saveStream} className="grid" autoComplete="off"><Ids c={c} id={s.id} />
                <label className="wide">Work stream<input name="title" required minLength={3} maxLength={80} defaultValue={s.title} /></label>
                <label>Part of the contract, if any<input name="part" maxLength={2} defaultValue={s.part} /></label>
                <label className="wide">Notes and detailing<textarea name="note" rows={6} maxLength={4000} defaultValue={s.note} placeholder="Approach, assumptions, who to speak to, what is agreed with the client" /></label>
                <div className="formacts"><Submit>Save work stream</Submit><Cancel /></div>
              </form>
            </details>
          )}
        </div>
        {s.note ? <p className="ps-text">{s.note}</p> : <Empty>{lead ? 'No notes yet. Press Change to write the approach and what is agreed.' : 'No notes yet.'}</Empty>}
      </section>
      <section className="glass ps-box">
        <div className="ps-top"><h3>Activities</h3>
          {lead && <details name="ps-add"><summary className="btn sm">Add activity</summary><ActForm c={c} streamId={s.id} /></details>}
        </div>
        {acts.length ? (
          <ul className="ps-list">
            {acts.map((a) => {
              const st = actState(site, a, today);
              const n = tasks.filter((t) => t.actId === a.id && t.status === 'open').length;
              return (
                <li key={a.id} id={`a-${a.id}`} className="ps-act">
                  <b>{a.title}</b>
                  <span className="meta">{span(a)}{a.ownerId ? `, ${c.name(a.ownerId)}` : ', no owner yet'}{n ? `, ${n} open ${n === 1 ? 'task' : 'tasks'}` : ''}</span>
                  <ActChip s={st} /><Meter value={pct(site, a)} tone={TONE[st]} /><span className="ps-pct">{pct(site, a)}%</span><ActFlags c={c} a={a} />
                  {a.note && <p className="ps-note">{a.note}</p>}
                  {(lead || a.ownerId === c.me.id) && (
                    <span className="acts">
                      <details name={`pa-${a.id}`} open={act === a.id || undefined}>
                        <summary className="btn sm">{lead ? (a.start ? 'Change' : 'Set dates') : 'Report progress'}</summary>
                        <ActForm c={c} a={a} />
                      </details>
                      {lead && <ActRemove c={c} a={a} />}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        ) : <Empty>No activities in this work stream yet.</Empty>}
      </section>
      {dates.length > 0 && (
        <section className="glass ps-box">
          <h3>Key dates</h3>
          <ul className="ps-list">
            {dates.map((d) => <li key={d.id}><span className="ps-when">{longDate(d.date)}</span><b>{d.title}</b><span className={`chip ${d.doneAt ? 'good' : d.date < today ? 'bad' : ''}`}>{d.doneAt ? 'Met' : d.date < today ? 'Missed' : 'Coming'}</span></li>)}
          </ul>
        </section>
      )}
      <Tables c={c} s={s} />
      <section className="glass ps-box">
        <div className="ps-top"><h3>Files</h3></div>
        <UploadBox c={c} where={`s:${s.id}`} />
        <FileRows c={c} files={filesOf(site, c.seat).filter((f) => f.streamId === s.id)} none={c.seat === 'client' ? 'No files have been shared with you in this work stream.' : 'No files in this work stream yet.'} />
      </section>
      <section className="glass ps-box">
        <div className="ps-top"><h3>Tasks</h3><NewTask c={c} streamId={s.id} /></div>
        <TaskList c={c} tasks={openTasks} open={open} none="No open tasks in this work stream." />
        {tasks.length > openTasks.length && (
          <details className="ps-more" open={tasks.some((t) => t.id === open && t.status === 'closed') || undefined}>
            <summary className="btn sm ghost">Closed tasks, {tasks.length - openTasks.length}</summary>
            <TaskList c={c} tasks={tasks.filter((t) => t.status === 'closed')} open={open} none="" />
          </details>
        )}
      </section>
    </>
  );
}
