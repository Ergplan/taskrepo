import Link from 'next/link';
import type { ReactNode } from 'react';
import { rated, shouted } from '../lib/board';
import { dueState, shortDate, type Task, type User } from '../lib/data';
import { involved } from '../lib/ops';
import { closeTask, deleteTask, editTask, reopenTask } from './actions';
import { RateForm, ShoutForm, Stars, Track } from './board';
import { Ask, Cancel, Submit } from './client';
import { commentTask, startTask, stepTask, tagTask } from './more';
import { TagPick, TaskFields } from './ui';

const when = (at: number) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(at));

type Props = {
  t: Task;
  me: User;
  users: User[];
  back: string;
  party: boolean;
  clients: string[];
  canAsk: boolean;
  helper: string;
  nameOf: (id: string) => string;
  edit?: boolean;
};

export function TaskCard({ t, me, users, back, party, clients, canAsk, helper, nameOf, edit }: Props) {
  const due = dueState(t.due);
  const isOpen = t.status === 'open';
  const admin = me.role === 'admin';
  const canEdit = t.createdById === me.id || admin;
  const canAct = involved(t, me);
  const rating = rated(t);
  const shout = shouted(t);
  const canRate = !isOpen && t.createdById === me.id && t.assigneeId !== me.id;
  const canShout = !isOpen && admin && t.assigneeId !== me.id;
  const steps = t.checklist ?? [];
  const comments = t.comments ?? [];
  const tagged = t.tagIds ?? [];
  const ids: ReactNode = (
    <>
      <input type="hidden" name="id" value={t.id} />
      <input type="hidden" name="back" value={back} />
    </>
  );
  return (
    <li id={`t-${t.id}`} data-keep className={party ? 'task party' : 'task'}>
      <div className="head">
        <h2>
          <Link href={`/?task=${t.id}`} scroll={false}>{t.title}</Link>
        </h2>
        <p className="tags">
          <span className={`chip ${!isOpen ? 'good' : due.late ? 'bad' : due.soon ? 'warn' : ''}`}>
            {isOpen ? due.label : `Closed ${shortDate(t.closedAt)}`}
          </span>
          {isOpen && t.startedAt && <span className="chip go">In progress</span>}
          {t.priority !== 'normal' && <span className={`chip ${t.priority === 'high' ? 'solid' : ''}`}>{t.priority === 'high' ? 'High priority' : 'Low priority'}</span>}
          {party && <span className="chip warn">Celebration</span>}
          {t.repeat && <span className="chip">Repeats {t.repeat}</span>}
          {t.project && <span className="chip">{t.project}</span>}
        </p>
      </div>
      <p className="meta">
        For {nameOf(t.assigneeId)}, assigned by {nameOf(t.createdById)} on {shortDate(t.createdAt)}
      </p>
      {tagged.length > 0 && (
        <p className="meta tagged">
          Tagged: {tagged.map((id) => <span key={id} className={`chip${id === me.id ? ' go' : ''}`}>{id === me.id ? 'You' : nameOf(id)}</span>)}
        </p>
      )}
      <Track task={t} />
      {t.details && <p className="details">{t.details}</p>}
      {(t.files?.length ?? 0) > 0 && (
        <p className="taskfiles">
          {t.files!.map((f) => <a key={f.id} className="chip" href={`/api/file/${f.id}`} target="_blank" rel="noopener">{f.name}</a>)}
        </p>
      )}

      {steps.length > 0 && (
        <div className="steps">
          {(
            <ul>
              {steps.map((s) => (
                <li key={s.id} className={s.done ? 'done' : ''}>
                  {canAct ? (
                    <form action={stepTask}>
                      {ids}
                      <input type="hidden" name="op" value="toggle" />
                      <input type="hidden" name="step" value={s.id} />
                      <button className="tickbox" aria-pressed={s.done} aria-label={`${s.done ? 'Mark not done' : 'Mark done'}: ${s.text}`}>{s.done ? '✓' : ''}</button>
                    </form>
                  ) : (
                    <span className="tickbox" aria-hidden="true">{s.done ? '✓' : ''}</span>
                  )}
                  <span>{s.text}</span>
                  {canAct && isOpen && (
                    <form action={stepTask}>
                      {ids}
                      <input type="hidden" name="op" value="remove" />
                      <input type="hidden" name="step" value={s.id} />
                      <button className="x" aria-label={`Remove step: ${s.text}`}>×</button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {t.update && (
        <blockquote>
          <p>{t.update}</p>
          <footer>{isOpen ? 'Earlier update' : 'Closing update'} from {nameOf(t.closedById)}</footer>
        </blockquote>
      )}
      {rating && (
        <p className="rating">
          <Stars n={rating.stars} /> Rated by {nameOf(rating.byId)}
          {rating.note && <q>{rating.note}</q>}
        </p>
      )}
      {shout && (
        <p className="rating shoutline">
          <b>Shout-out</b> from {nameOf(shout.byId)}
          <q>{shout.note}</q>
        </p>
      )}

      <div className="acts">
        {/* Close with update comes first on every open task, so it is always in the same place. */}
        {isOpen && canAct && (
          <details name={`act-${t.id}`}>
            <summary className="btn sm">Close with update</summary>
            <form action={closeTask} className="stack">
              {ids}
              <label>
                What was done
                <textarea name="update" rows={3} required minLength={3} maxLength={4000} placeholder="Share the outcome, links or numbers the team should know" />
              </label>
              {t.repeat && <p className="meta">This task repeats {t.repeat}: closing it opens the next one.</p>}
              <div className="formacts">
                <Submit busy="Closing…">Close task</Submit>
                <Cancel />
              </div>
            </form>
          </details>
        )}
        {/* Change details sits second on every open task: title, client, person, date, priority and notes in one form. */}
        {isOpen && canEdit && (
          <details name={`act-${t.id}`} open={edit || undefined}>
            <summary className="btn sm">Change details</summary>
            <form action={editTask} className="grid" autoComplete="off">
              {ids}
              <TaskFields users={users} meId={me.id} task={t} clients={clients} />
              <div className="formacts">
                <Submit>Save changes</Submit>
                <Cancel />
              </div>
            </form>
          </details>
        )}
        {isOpen && canAct && (
          <form action={startTask}>
            {ids}
            <Submit className={t.startedAt ? 'btn ghost sm' : 'btn sm go'} busy="Saving…">{t.startedAt ? 'Mark not started' : 'Start'}</Submit>
          </form>
        )}
        {isOpen && canAct && (
          <details name={`act-${t.id}`}>
            <summary className="btn ghost sm">{tagged.length ? `Tagged (${tagged.length})` : 'Tag teammates'}</summary>
            <form action={tagTask} className="grid" autoComplete="off">
              {ids}
              <TagPick users={users} meId={me.id} now={tagged} skip={t.assigneeId} />
              <div className="formacts">
                <Submit busy="Saving…">Save tags</Submit>
                <Cancel />
              </div>
            </form>
          </details>
        )}
        {isOpen && !canAct && tagged.includes(me.id) && (
          <form action={tagTask}>
            {ids}
            <input type="hidden" name="leave" value="1" />
            <Submit className="btn ghost sm" busy="Saving…">Untag me</Submit>
          </form>
        )}
        {isOpen && canAct && (
          <details name={`act-${t.id}`}>
            <summary className="btn ghost sm">Add a step</summary>
            <form action={stepTask} className="addstep">
              {ids}
              <input type="hidden" name="op" value="add" />
              <input name="text" required maxLength={200} placeholder="What needs to happen" aria-label="New step" />
              <Submit className="btn sm" busy="Adding…">Add step</Submit>
              <Cancel small />
            </form>
          </details>
        )}
        <details name={`act-${t.id}`}>
          <summary className="btn ghost sm">Comments{comments.length ? ` (${comments.length})` : ''}</summary>
          <div className="stack">
            {comments.length > 0 && (
              <ul className="comments">
                {comments.map((c) => (
                  <li key={c.id}>
                    <b>{nameOf(c.byId)}</b> <small>{when(c.at)}</small>
                    <p>{c.text}</p>
                  </li>
                ))}
              </ul>
            )}
            <form action={commentTask} className="stack">
              {ids}
              <label>
                Add a comment, seen by the whole team
                <textarea name="text" rows={2} required minLength={2} maxLength={2000} placeholder="A question, a progress note or a link" />
              </label>
              <div className="formacts">
                <Submit busy="Posting…">Post comment</Submit>
                <Cancel />
              </div>
            </form>
          </div>
        </details>
        {canShout && (
          <details name={`act-${t.id}`}>
            <summary className="btn sm">{shout ? 'Change shout-out' : 'Give a shout-out'}</summary>
            <ShoutForm ids={ids} now={shout} />
          </details>
        )}
        {canRate && (
          <details name={`act-${t.id}`}>
            <summary className="btn sm">{rating ? 'Change rating' : 'Rate this work'}</summary>
            <RateForm ids={ids} now={rating} />
          </details>
        )}
        {isOpen && canAsk && (
          <details name={`act-${t.id}`}>
            <summary className="btn ghost sm">Ask for help</summary>
            <Ask taskId={t.id} title={t.title} due={t.due ? due.label : ''} suggest={helper} back={back} />
          </details>
        )}
        <Link className="btn ghost sm" href={`/agent?task=${t.id}`}>Ask Claude</Link>
        {!isOpen && canAct && (
          <form action={reopenTask}>
            {ids}
            <Submit className="btn sm" busy="Reopening…">Reopen</Submit>
          </form>
        )}
        {admin && (
          <details name={`act-${t.id}`}>
            <summary className="btn ghost sm">Delete</summary>
            <form action={deleteTask} className="stack">
              {ids}
              <p>Delete this task for everyone? Its details, steps and comments go with it and cannot be brought back.</p>
              <div className="formacts">
                <Submit className="btn danger" busy="Deleting…">Delete task</Submit>
                <Cancel />
              </div>
            </form>
          </details>
        )}
      </div>
    </li>
  );
}

// One sticky note on the board: the title in handwriting, who has it, when it is due, and one quick action.
export function Note({ t, me, back, party, nameOf, tilt, hideClient }: { t: Task; me: User; back: string; party: boolean; nameOf: (id: string) => string; tilt: number; hideClient?: boolean }) {
  const due = dueState(t.due);
  const isOpen = t.status === 'open';
  const steps = t.checklist ?? [];
  const done = steps.filter((s) => s.done).length;
  const hue = party ? 'party' : t.priority === 'high' ? 'pink' : t.priority === 'low' ? 'green' : t.startedAt ? 'blue' : 'yellow';
  const initials = (id: string) => nameOf(id).split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return (
    <li id={`t-${t.id}`} data-keep data-id={t.id} className={`note ${hue} tilt${tilt}`}>
      <Link href={`/?task=${t.id}&layout=list`} className="scrawl">{t.title}</Link>
      <p className="notemeta">
        <span className={`chip ${!isOpen ? 'good' : due.late ? 'bad' : due.soon ? 'warn' : ''}`}>{isOpen ? due.label : `Closed ${shortDate(t.closedAt)}`}</span>
        {isOpen && t.startedAt && <span className="chip doing">In progress</span>}
        {isOpen && t.priority === 'high' && <span className="chip bad">High priority</span>}
        {t.project && !hideClient && <span className="chip">{t.project}</span>}
        {steps.length > 0 && <span className="chip">{done}/{steps.length} steps</span>}
        {(t.comments?.length ?? 0) > 0 && <span className="chip">{t.comments!.length} {t.comments!.length === 1 ? 'comment' : 'comments'}</span>}
        {(t.files?.length ?? 0) > 0 && <span className="chip">{t.files!.length} {t.files!.length === 1 ? 'file' : 'files'}</span>}
        {(t.tagIds?.length ?? 0) > 0 && <span className={`chip${t.tagIds!.includes(me.id) ? ' doing' : ''}`} title={`Tagged: ${t.tagIds!.map(nameOf).join(', ')}`}>{t.tagIds!.includes(me.id) ? 'You are tagged' : `${t.tagIds!.length} tagged`}</span>}
      </p>
      <p className="who">
        <span className="avatar" title={nameOf(t.assigneeId)}>{initials(t.assigneeId)}</span>
        {nameOf(t.assigneeId)}
      </p>
      <p className="by">Assigned by {nameOf(t.createdById)}</p>
      {isOpen && !t.startedAt && involved(t, me) && (
        <form action={startTask}>
          <input type="hidden" name="id" value={t.id} />
          <input type="hidden" name="back" value={back} />
          <Submit className="btn sm go" busy="Moving…">Start</Submit>
        </form>
      )}
      {isOpen && t.startedAt && involved(t, me) && (
        <Link className="btn sm" href={`/?task=${t.id}&layout=list`}>Close with update</Link>
      )}
      {isOpen && (t.createdById === me.id || me.role === 'admin') && (
        <Link className="btn ghost sm notedit" href={`/?task=${t.id}&layout=list&edit=1`}>Change details</Link>
      )}
    </li>
  );
}
