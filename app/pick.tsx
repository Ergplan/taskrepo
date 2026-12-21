'use client';

import { useEffect, useRef, useState } from 'react';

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
          <input name="newClient" required minLength={2} maxLength={60} autoFocus placeholder="Haldiram, BRPL, internal" />
        </label>
      )}
    </>
  );
}
