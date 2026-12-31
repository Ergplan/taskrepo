import Link from 'next/link';
import { Cancel, Submit } from '../../client';
import { isOpen, longDate, mastersOf, runs, subsOf, works, type Note, type STask } from '../../../lib/sites';
import { addMaster, addSub, askClaude, closeBoardTask, postInThread, removeBoardTask, reopenBoardTask, saveBoardTask } from '../actions';
import { Bin, type Ctx, dueChip, Empty, Ids, link, Meter, Pen, when } from './bits';

// A team board: master tasks on the left, and on the right the one that is open, with its sub-tasks and its thread.
// Anyone on the project starts a master task and gives sub-tasks to other people on it. Claude answers only when asked.
const initials = (name: string) => name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
const progress = (subs: STask[]) => (subs.length ? Math.round((subs.filter((s) => s.status === 'closed').length / subs.length) * 100) : 0);

function People({ c, name = 'assigneeId', value = '' }: { c: Ctx; name?: string; value?: string }) {
  return (
    <select name={name} required defaultValue={value} aria-label="Who it is for">
      <option value="">Who is it for?</option>
      {c.people.filter((u) => u.active).map((u) => <option key={u.id} value={u.id}>{u.name}{u.id === c.me.id ? ' (you)' : ''}</option>)}
    </select>
  );
}

export function Board({ c, open, show, ai }: { c: Ctx; open: string; show: string; ai: boolean }) {
  const { site, me, seat } = c;
  if (!isOpen(site)) return null;
  const can = works(seat);
  const all = mastersOf(site).sort((a, b) => b.createdAt - a.createdAt);
  const involved = (t: STask) => t.createdById === me.id || subsOf(site, t.id).some((s) => s.assigneeId === me.id && s.status === 'open');
  const lists = { open: all.filter((t) => t.status === 'open'), mine: all.filter((t) => t.status === 'open' && involved(t)), closed: all.filter((t) => t.status === 'closed') };
  const which = show === 'mine' || show === 'closed' ? show : 'open';
  const master = all.find((t) => t.id === open);
  const noOne = c.people.filter((u) => u.active).length === 0;
  return (
    <div className="bd">
      <aside className="bd-list" aria-label="Master tasks">
        <div className="bd-filter">
          {(['open', 'mine', 'closed'] as const).map((k) => (
            <Link key={k} href={link(site, { show: k === 'open' ? '' : k, task: open })} aria-current={which === k ? 'page' : undefined}>{k === 'open' ? 'Open' : k === 'mine' ? 'Mine' : 'Closed'} <span>{lists[k].length}</span></Link>
          ))}
        </div>
        {can && (
          <details name="bd-new" className="bd-new" open={all.length === 0 || undefined}>
            <summary className="btn accent">New master task</summary>
            <form action={addMaster} className="stack" autoComplete="off"><Ids c={c} />
              <label>What needs to happen<input name="title" required minLength={3} maxLength={200} placeholder="Faster load of the 15-minute dashboard" /></label>
              <label>Details, if any<textarea name="details" rows={3} maxLength={4000} placeholder="What is wrong today, what good looks like, who asked for it" /></label>
              <label>Due, if there is a date<input type="date" name="due" /></label>
              <div className="formacts"><Submit>Start master task</Submit><Cancel small /></div>
            </form>
          </details>
        )}
        {lists[which].length ? (
          <ul className="bd-items">
            {lists[which].map((t) => {
              const subs = subsOf(site, t.id), done = subs.filter((s) => s.status === 'closed').length;
              return (
                <li key={t.id}>
                  <Link className="bd-item" href={link(site, { show: which === 'open' ? '' : which, task: t.id })} aria-current={t.id === open ? 'true' : undefined}>
                    <b>{t.title}</b>
                    <span className="bd-meta">
                      <span>{c.name(t.createdById)}</span>
                      {subs.length > 0 ? <span>{done} of {subs.length} done</span> : <span>No sub-tasks yet</span>}
                      {t.comments.length > 0 && <span>{t.comments.length} {t.comments.length === 1 ? 'message' : 'messages'}</span>}
                    </span>
                    {subs.length > 0 && <Meter value={progress(subs)} tone={done === subs.length ? 'good' : 'go'} />}
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : <Empty>{which === 'open' ? (can ? 'No master tasks yet. Start the first one above.' : 'No master tasks yet.') : which === 'mine' ? 'Nothing open that you started or have a sub-task under.' : 'No closed master tasks yet.'}</Empty>}
      </aside>

      <section className="bd-pane" aria-label={master ? master.title : 'Master task'}>
        {!master ? (
          <div className="bd-blank">
            <h2>{all.length ? 'Choose a master task' : 'How this project works'}</h2>
            <p>{site.about}</p>
            <ul>
              <li>A <b>master task</b> is one improvement or piece of work. Anyone on the project can start one.</li>
              <li>Break it into <b>sub-tasks</b> and give each to a person on the project. They are told by email.</li>
              <li>Talk it through in the <b>thread</b> under the master task. Everyone with a hand in it is kept posted.</li>
              {ai && <li><b>Ask Claude</b> in a thread when you want suggestions. It answers there and changes nothing itself.</li>}
            </ul>
            {noOne && <p className="meta">Nobody is on this project yet. {runs(seat) ? <Link href={link(site, { tab: 'people' })}>Add the people under People</Link> : 'An admin adds the people under People.'}</p>}
          </div>
        ) : <Master c={c} t={master} ai={ai} can={can} />}
      </section>
    </div>
  );
}

function Master({ c, t, ai, can }: { c: Ctx; t: STask; ai: boolean; can: boolean }) {
  const { site, me, seat } = c;
  const subs = subsOf(site, t.id).sort((a, b) => Number(a.status === 'closed') - Number(b.status === 'closed') || a.createdAt - b.createdAt);
  const done = subs.filter((s) => s.status === 'closed').length, left = subs.length - done;
  const holds = (x: STask) => runs(seat) || (can && (x.assigneeId === me.id || x.createdById === me.id));
  const mine = holds(t), isOpenNow = t.status === 'open';
  return (
    <>
      <header className="bd-head">
        <div className="ps-titleline">
          <p className="ps-over">Master task, started by {c.name(t.createdById)} on {when(t.createdAt)}</p>
          <h2>{t.title}</h2>
          {mine && isOpenNow && (
            <details name="bd-act" className="ps-pen">
              <summary className="iconbtn" title="Change" aria-label={`Change the master task ${t.title}`}><Pen /></summary>
              <form action={saveBoardTask} className="grid" autoComplete="off"><Ids c={c} id={t.id} />
                <label className="wide">What needs to happen<input name="title" required minLength={3} maxLength={200} defaultValue={t.title} /></label>
                <label className="wide">Details<textarea name="details" rows={4} maxLength={4000} defaultValue={t.details} /></label>
                <label>Due<input type="date" name="due" defaultValue={t.due} /></label>
                <div className="formacts"><Submit>Save master task</Submit><Cancel /></div>
              </form>
            </details>
          )}
        </div>
        <p className="bd-facts">
          {dueChip(t, c.today)}
          {subs.length > 0 && <span><Meter value={progress(subs)} tone={left ? 'go' : 'good'} /> {done} of {subs.length} sub-tasks done</span>}
        </p>
      </header>
      {t.details && <p className="ps-text bd-details">{t.details}</p>}
      {t.status === 'closed' && <p className="bd-update"><b>Closed by {c.name(t.closedById)} on {when(t.closedAt)}.</b> {t.update}</p>}

      <section className="bd-block">
        <h3>Sub-tasks</h3>
        {subs.length ? (
          <ul className="bd-subs">
            {subs.map((s) => (
              <li key={s.id} id={`t-${s.id}`} className={`bd-sub${s.status === 'closed' ? ' done' : ''}`}>
                <span className="bd-tick" aria-hidden="true">{s.status === 'closed' ? '✓' : ''}</span>
                <b>{s.title}</b>
                <span className="bd-meta"><span className="bd-who">{c.name(s.assigneeId)}</span>{dueChip(s, c.today)}</span>
                <span className="acts">
                  {s.status === 'open' && holds(s) && (
                    <>
                      <details name="bd-act">
                        <summary className="btn sm">Done</summary>
                        <form action={closeBoardTask} className="stack"><Ids c={c} id={s.id} />
                          <label>What was done<textarea name="update" required minLength={3} maxLength={4000} rows={3} placeholder="The result, and where to find it" /></label>
                          <div className="formacts"><Submit>Close sub-task</Submit><Cancel small /></div>
                        </form>
                      </details>
                      <details name="bd-act">
                        <summary className="iconbtn" title="Change" aria-label={`Change the sub-task ${s.title}`}><Pen /></summary>
                        <form action={saveBoardTask} className="grid" autoComplete="off"><Ids c={c} id={s.id} />
                          <label className="wide">What needs doing<input name="title" required minLength={3} maxLength={300} defaultValue={s.title} /></label>
                          <label>Who it is for<People c={c} value={s.assigneeId} /></label>
                          <label>Due date, if any<input type="date" name="due" defaultValue={s.due} /></label>
                          {s.details ? <label className="wide">More detail<textarea name="details" rows={2} maxLength={4000} defaultValue={s.details} /></label> : <input type="hidden" name="details" value="" />}
                          <div className="formacts"><Submit>Save sub-task</Submit><Cancel /></div>
                        </form>
                      </details>
                    </>
                  )}
                  {s.status === 'closed' && holds(s) && isOpenNow && <form action={reopenBoardTask}><Ids c={c} id={s.id} /><Submit className="btn ghost sm" busy="Reopening…">Reopen</Submit></form>}
                  {(runs(seat) || (can && s.createdById === me.id)) && (
                    <details name="bd-act">
                      <summary className="iconbtn" title="Delete" aria-label={`Delete the sub-task ${s.title}`}><Bin /></summary>
                      <form action={removeBoardTask} className="stack"><Ids c={c} id={s.id} />
                        <p>Delete the sub-task “{s.title}”? This cannot be undone.</p>
                        <div className="formacts"><Submit className="btn danger sm" busy="Deleting…">Delete sub-task</Submit><Cancel small /></div>
                      </form>
                    </details>
                  )}
                </span>
                {s.details && s.status === 'open' && <p className="bd-more">{s.details}</p>}
                {s.status === 'closed' && s.update && <p className="bd-more">{c.name(s.closedById)}: {s.update}</p>}
              </li>
            ))}
          </ul>
        ) : <Empty>No sub-tasks yet. Break the work into pieces and give each to someone.</Empty>}
        {can && isOpenNow && (
          <form action={addSub} className="bd-add" autoComplete="off"><Ids c={c} /><input type="hidden" name="master" value={t.id} />
            <h4>Add a sub-task</h4>
            <label className="wide">What needs doing<input name="title" required minLength={3} maxLength={300} placeholder="Describe the sub-task, for example: Post the data on the dashboard once the SIM card is available" /></label>
            <label>Who it is for<People c={c} /></label>
            <label>Due date, if any<input type="date" name="due" /></label>
            <Submit className="btn accent sm" busy="Adding…">Add sub-task</Submit>
          </form>
        )}
      </section>

      <section className="bd-block">
        <h3>Discussion on this master task</h3>
        {t.comments.length ? (
          <ol className="bd-thread">
            {t.comments.map((n) => <Message key={n.id} c={c} t={t} n={n} can={can && isOpenNow} />)}
          </ol>
        ) : <Empty>No messages yet. Questions, decisions and progress on this master task go here. This is separate from adding sub-tasks.</Empty>}
        {seat !== 'none' && (
          <form action={postInThread} className="bd-say"><Ids c={c} id={t.id} />
            <textarea name="text" required minLength={1} maxLength={2000} rows={2} placeholder="Write a message to everyone working on this master task" aria-label="Message" />
            <Submit className="btn accent sm" busy="Sending…">Send message</Submit>
          </form>
        )}
        {ai && can && isOpenNow && (
          <details name="bd-act" className="bd-ask">
            <summary className="btn sm">Ask Claude for suggestions</summary>
            <form action={askClaude} className="stack"><Ids c={c} id={t.id} />
              <label>What do you want help with? Leave it empty to ask for the sub-tasks this still needs.<input name="question" maxLength={1000} placeholder="What are we missing? How should we test this?" /></label>
              <p className="meta">Claude reads this master task, its sub-tasks and this thread, and answers here for everyone to see. It changes nothing itself.</p>
              <div className="formacts"><Submit busy="Claude is reading the thread…">Ask Claude</Submit><Cancel small /></div>
            </form>
          </details>
        )}
      </section>

      <footer className="bd-foot">
        {mine && isOpenNow && (
          <details name="bd-act">
            <summary className="btn sm">Close master task</summary>
            {left > 0 ? <p className="meta">{left} {left === 1 ? 'sub-task is' : 'sub-tasks are'} still open. Close {left === 1 ? 'it' : 'them'} first.</p> : (
              <form action={closeBoardTask} className="stack"><Ids c={c} id={t.id} />
                <label>What was achieved<textarea name="update" required minLength={3} maxLength={4000} rows={3} /></label>
                <div className="formacts"><Submit>Close master task</Submit><Cancel small /></div>
              </form>
            )}
          </details>
        )}
        {mine && !isOpenNow && <form action={reopenBoardTask}><Ids c={c} id={t.id} /><Submit className="btn ghost sm" busy="Reopening…">Reopen master task</Submit></form>}
        {(runs(seat) || (can && t.createdById === me.id)) && subs.length === 0 && (
          <details name="bd-act">
            <summary className="btn ghost sm">Delete</summary>
            <form action={removeBoardTask} className="stack"><Ids c={c} id={t.id} back={link(site)} />
              <p>Delete the master task “{t.title}” and its thread? This cannot be undone.</p>
              <div className="formacts"><Submit className="btn danger sm" busy="Deleting…">Delete master task</Submit><Cancel small /></div>
            </form>
          </details>
        )}
      </footer>
    </>
  );
}

function Message({ c, t, n, can }: { c: Ctx; t: STask; n: Note; can: boolean }) {
  const who = n.ai ? 'Claude' : c.name(n.byId);
  return (
    <li id={`n-${n.id}`} className={`bd-msg${n.ai ? ' ai' : ''}`}>
      <span className="bd-face" aria-hidden="true">{n.ai ? 'C' : initials(who)}</span>
      <div>
        <p className="bd-by"><b>{who}</b>{n.ai && <span className="chip">AI, asked by {c.name(n.askedById ?? '')}</span>}<time>{when(n.at)}</time></p>
        <p className="ps-text">{n.text}</p>
        {n.ideas && n.ideas.length > 0 && (
          <ul className="bd-ideas">
            {n.ideas.map((i) => {
              const taken = i.takenAs && c.site.tasks.some((x) => x.id === i.takenAs);
              return (
                <li key={i.id}>
                  <div><b>{i.title}</b>{i.why && <span>{i.why}</span>}</div>
                  {taken ? <span className="chip good">Added as a sub-task</span> : can && (
                    <details name="bd-act">
                      <summary className="btn sm">Add as sub-task</summary>
                      <form action={addSub} className="bd-add" autoComplete="off"><Ids c={c} /><input type="hidden" name="master" value={t.id} /><input type="hidden" name="note" value={n.id} /><input type="hidden" name="idea" value={i.id} />
                        <label className="wide">What needs doing<input name="title" required minLength={3} maxLength={200} defaultValue={i.title} /></label>
                        <label>Who it is for<People c={c} /></label>
                        <label>Due date, if any<input type="date" name="due" /></label>
                        <Submit className="btn accent sm" busy="Adding…">Add sub-task</Submit>
                      </form>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </li>
  );
}
