'use client';

import { useEffect, useRef, useState } from 'react';
import { lookalike } from '../lib/alike';

export const NEW_CLIENT = '__new';

// The client of a new task, which must have one: pick it, or choose "+ New client…" and type its name right here,
// and it is added as a client when the task is saved. (Editing a task uses a plain list; see TaskFields.)
export function ClientPick({ clients, value }: { clients: string[]; value: string }) {
  const select = useRef<HTMLSelectElement>(null);
  const [pick, setPick] = useState(value);
  // Cancel resets the form; follow the select back to where it started.
  useEffect(() => {
    const form = select.current?.form;
    if (!form) return;
    const reset = () => setTimeout(() => setPick(select.current?.value ?? ''), 0);
    form.addEventListener('reset', reset);
    return () => form.removeEventListener('reset', reset);
  }, []);
  return (
    <>
      <label>
        Client
        <select ref={select} name="project" required defaultValue={value} autoComplete="off" onChange={(e) => setPick(e.target.value)}>
          <option value="" disabled>Choose a client</option>
          {clients.map((name) => <option key={name} value={name}>{name}</option>)}
          <option value={NEW_CLIENT}>+ New client…</option>
        </select>
      </label>
      {pick === NEW_CLIENT && (
        <label className="newclientname">
          New client&rsquo;s name
          <NewName name="newClient" clients={clients} autoFocus onUse={(name) => {
            if (select.current) select.current.value = name;
            setPick(name);
          }} />
        </label>
      )}
    </>
  );
}

// The box for a new client's name (or a client's new name). While the person types, a name that looks like a client
// that already exists is pointed out, and the form then needs a tick saying it really is a different client.
export function NewName({ name, clients, initial = '', autoFocus, onUse }: { name: string; clients: string[]; initial?: string; autoFocus?: boolean; onUse?: (client: string) => void }) {
  const box = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(initial);
  useEffect(() => {
    const form = box.current?.form;
    if (!form) return;
    const reset = () => setTimeout(() => setText(box.current?.value ?? initial), 0);
    form.addEventListener('reset', reset);
    return () => form.removeEventListener('reset', reset);
  }, [initial]);
  const typed = text.replace(/\s+/g, ' ').trim();
  const like = typed && typed !== initial ? lookalike(typed, clients.filter((c) => c !== initial)) : null;
  return (
    <>
      <input ref={box} name={name} required minLength={2} maxLength={60} autoFocus={autoFocus} autoComplete="off" defaultValue={initial} placeholder="Haldiram, BRPL, internal" onInput={(e) => setText(e.currentTarget.value)} />
      {like && (
        <span className="alike" role="status">
          <span>{like.same ? <><b>{like.name}</b> is already a client.</> : <>This looks like <b>{like.name}</b>, which is already a client.</>}</span>
          {onUse ? <button type="button" className="btn sm" onClick={() => onUse(like.name)}>Use {like.name}</button> : <a className="btn sm" href={`/?project=${encodeURIComponent(like.name)}`}>Open {like.name}</a>}
          {!like.same && (
            <label className="tick">
              <input type="checkbox" name="different" required /> No, this is a different client
            </label>
          )}
        </span>
      )}
    </>
  );
}
