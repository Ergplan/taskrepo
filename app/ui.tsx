import type { Task, User } from '../lib/data';
import { KeepPlace } from './client';
import { ClientPick } from './pick';

export type Query = Record<string, string | undefined>;

export function Notice({ sp }: { sp: Query }) {
  // KeepPlace is rendered on every page load, so after any button the page returns to where the person was.
  // Each page load draws the message afresh, so a repeated message ("Saved.") is announced again.
  const stamp = Date.now();
  const keep = <KeepPlace stamp={stamp} />;
  if (sp.error) return <>{keep}<p key={stamp} className="notice bad" role="alert">{sp.error}</p></>;
  if (sp.done) return <>{keep}<p key={stamp} className="notice good" role="status">{sp.done}</p></>;
  return keep;
}

export function PasswordFields() {
  return (
    <>
      <label>
        Password, at least 6 characters
        <input type="password" name="password" required minLength={6} autoComplete="new-password" />
      </label>
      <label>
        Password again
        <input type="password" name="confirm" required minLength={6} autoComplete="new-password" />
      </label>
    </>
  );
}

export function TaskFields({ users, meId, task, project, clients }: { users: User[]; meId: string; task?: Task; project?: string; clients: string[] }) {
  return (
    <>
      <label className="wide">
        What needs doing
        <input name="title" required minLength={3} maxLength={200} defaultValue={task?.title} />
      </label>
      <label className="wide">
        Details
        <textarea name="details" rows={3} maxLength={4000} defaultValue={task?.details} />
      </label>
      <label>
        For
        <select name="assigneeId" autoComplete="off" required defaultValue={task?.assigneeId ?? ''}>
          <option value="" disabled>Choose a person</option>
          {users.filter((u) => u.active || u.id === task?.assigneeId).map((u) => (
            <option key={u.id} value={u.id}>{u.name}{u.id === meId ? ' (me)' : ''}{u.active ? '' : ' (deactivated)'}</option>
          ))}
        </select>
      </label>
      <label>
        Priority
        <select name="priority" autoComplete="off" defaultValue={task?.priority ?? 'normal'}>
          <option value="high">High</option>
          <option value="normal">Normal</option>
          <option value="low">Low</option>
        </select>
      </label>
      <label>
        Due date
        <input type="date" name="due" autoComplete="off" defaultValue={task?.due} />
      </label>
      {task ? (
        // Editing: a plain list (drawn on the server, as each task on the board carries this form). Every task needs a
        // client, so an older task without one has to be given one when its details are saved.
        <label>
          Client
          <select name="project" autoComplete="off" defaultValue={task.project} required>
            <option value="" disabled>Choose a client</option>
            {clients.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
      ) : (
        // Keyed by the client in view, so moving to another client starts the box on that client, not the last one picked.
        <ClientPick key={project ?? ''} clients={clients} value={project ?? ''} />
      )}
      <label>
        Repeats
        <select name="repeat" autoComplete="off" defaultValue={task?.repeat ?? ''}>
          <option value="">Does not repeat</option>
          <option value="weekly">Every week</option>
          <option value="monthly">Every month</option>
        </select>
      </label>
      {!task && <TagPick users={users} meId={meId} />}
      {!task && (
        <label className="wide">
          Steps, optional: one per line
          <textarea name="steps" rows={3} maxLength={4000} placeholder={'Collect the bills\nCheck the tariff\nSend the note'} />
        </label>
      )}
    </>
  );
}

// Teammates to tag on a task, so they know who is doing it. Ticked boxes; the person it is for is left out when saved.
export function TagPick({ users, meId, now = [], skip = '' }: { users: User[]; meId: string; now?: string[]; skip?: string }) {
  const people = users.filter((u) => (u.active || now.includes(u.id)) && u.id !== skip);
  return (
    <fieldset className="wide tagpick">
      <legend>Tag teammates, optional: they are told who is doing it</legend>
      {people.map((u) => (
        <label key={u.id} className="tagbox">
          <input type="checkbox" name="tagIds" autoComplete="off" value={u.id} defaultChecked={now.includes(u.id)} />
          <span>{u.name}{u.id === meId ? ' (me)' : ''}</span>
        </label>
      ))}
    </fieldset>
  );
}
