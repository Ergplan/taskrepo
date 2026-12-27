'use client';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';

type Place = { value: string; label: string };
type Line = { name: string; pct: number; error?: string; done?: boolean };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// One request, tried again up to three times when the network drops or the server stumbles.
async function tryFetch(url: string, init: RequestInit) {
  let last: unknown;
  for (let n = 0; n < 4; n++) {
    try {
      const res = await fetch(url, init);
      if (res.status < 500 || n === 3) return res;
    } catch (e) {
      last = e;
      if (n === 3) throw e;
    }
    await wait(800 * (n + 1));
  }
  throw last;
}

// Sends files to the project's Google Drive folder, a piece at a time, so large drawings and reports go through.
export function Uploader({ siteId, places, where, taskId, max }: { siteId: string; places?: Place[]; where?: string; taskId?: string; max: number }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [place, setPlace] = useState(where ?? '');
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const set = (i: number, patch: Partial<Line>) => setLines((all) => all.map((l, k) => (k === i ? { ...l, ...patch } : l)));

  async function one(file: File, i: number) {
    if (file.size > max) return set(i, { error: `Too large: files can be up to ${Math.round(max / 1048576)} MB.` });
    if (!file.size) return set(i, { error: 'This file is empty.' });
    const begin = await tryFetch('/api/projects/files', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ site: siteId, name: file.name, type: file.type, size: file.size, where: place, taskId: taskId ?? '' }) });
    const opened = (await begin.json().catch(() => ({}))) as { id?: string; chunk?: number; error?: string };
    if (!begin.ok || !opened.id || !opened.chunk) return set(i, { error: opened.error ?? 'The upload could not be started.' });
    let start = 0;
    while (start < file.size) {
      const res = await tryFetch(`/api/projects/files/${opened.id}?site=${siteId}&start=${start}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: file.slice(start, start + opened.chunk) });
      const out = (await res.json().catch(() => ({}))) as { done?: boolean; next?: number; error?: string };
      if (!res.ok) return set(i, { error: out.error ?? 'The upload stopped. Try again.' });
      if (out.done) break;
      if (typeof out.next !== 'number' || out.next <= start) return set(i, { error: 'The upload stopped. Try again.' });
      start = out.next;
      set(i, { pct: Math.round((100 * start) / file.size) });
    }
    set(i, { pct: 100, done: true });
  }
  async function go() {
    const files = [...(input.current?.files ?? [])];
    if (!files.length || busy) return;
    if (!taskId && !place) return setLines([{ name: 'Choose where the files belong first.', pct: 0, error: ' ' }]);
    setBusy(true);
    setLines(files.map((f) => ({ name: f.name, pct: 0 })));
    for (const [i, f] of files.entries()) {
      try {
        await one(f, i);
      } catch {
        set(i, { error: 'The connection dropped. Try again.' });
      }
    }
    setBusy(false);
    if (input.current) input.current.value = '';
    router.refresh();
  }
  return (
    <div className="ps-up">
      <label className="ps-upfile">Files<input ref={input} type="file" multiple disabled={busy} /></label>
      {places && !where && (
        <label>Belongs to
          <select value={place} onChange={(e) => setPlace(e.target.value)} disabled={busy}>
            <option value="" disabled>Choose a work stream or activity</option>
            {places.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        </label>
      )}
      <button type="button" className="btn accent sm" onClick={go} disabled={busy}>{busy ? 'Uploading…' : 'Upload'}</button>
      {lines.length > 0 && (
        <ul className="ps-uplines" aria-live="polite">
          {lines.map((l, i) => (
            <li key={i} className={l.error ? 'bad' : l.done ? 'good' : ''}>
              <span>{l.name}</span>
              {l.error ? <b>{l.error}</b> : l.done ? <b>Saved</b> : <><progress max={100} value={l.pct} /><b>{l.pct}%</b></>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Fetches a stored file piece by piece and hands it to the browser as a download.
export function Download({ siteId, id, name, size }: { siteId: string; id: string; name: string; size: number }) {
  const [pct, setPct] = useState(-1);
  const [error, setError] = useState('');
  async function go() {
    if (pct >= 0) return;
    setError('');
    setPct(0);
    try {
      const parts: ArrayBuffer[] = [];
      for (let from = 0; from < size; ) {
        const res = await tryFetch(`/api/projects/files/${id}?site=${siteId}&from=${from}`, {});
        if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'That file could not be opened.');
        const part = await res.arrayBuffer();
        if (!part.byteLength) throw new Error('That file could not be opened.');
        parts.push(part);
        from += part.byteLength;
        setPct(Math.round((100 * from) / size));
      }
      const url = URL.createObjectURL(new Blob(parts, { type: 'application/octet-stream' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: name });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60e3);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That file could not be opened.');
    }
    setPct(-1);
  }
  return (
    <>
      <button type="button" className="btn sm" onClick={go} disabled={pct >= 0}>{pct >= 0 ? `Downloading ${pct}%` : 'Download'}</button>
      {error && <span className="ps-uperr" role="alert">{error}</span>}
    </>
  );
}
