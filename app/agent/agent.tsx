'use client';

import Link from 'next/link';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';

// Ask Claude: a conversation with the agent. Questions are answered from the app's data; changes come back as
// proposals the person confirms with Do it (or turns down with Cancel). Files go up with a message and are read there.

type Turn = { role: 'user' | 'assistant'; content: Record<string, unknown>[] };
type Proposal = { id: string; tool: string; title: string; lines: string[] };
type Done = { id: string; ok: boolean; text: string };
type Item =
  | { who: 'me'; text: string; files: string[]; failed?: boolean }
  | { who: 'agent'; text: string }
  | { who: 'done'; ok: boolean; text: string }
  | { who: 'note'; text: string };
export type Example = { group: string; items: { text: string; send: boolean; attach?: boolean }[] };
type Saved = { history: Turn[]; items: Item[]; proposals: Proposal[] };

const ACCEPT = '.pdf,.png,.jpg,.jpeg,.gif,.webp,.docx,.xlsx,.xlsm,.pptx,.csv,.tsv,.txt,.md,.json,.eml,.html';
const MAX_BYTES = 4 * 1024 * 1024;
const kb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

// Claude's replies: plain text with **bold**, [links](/?task=…) and "- " bullets. Built as elements, never as HTML.
function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let at = 0;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(text))) {
    if (m.index > at) out.push(text.slice(at, m.index));
    if (m[1]) out.push(<b key={`${key}b${n++}`}>{m[1]}</b>);
    else {
      const href = m[3];
      if (href.startsWith('/') && !href.startsWith('//')) out.push(<Link key={`${key}l${n++}`} href={href}>{m[2]}</Link>);
      else if (/^https:\/\//.test(href)) out.push(<a key={`${key}l${n++}`} href={href} target="_blank" rel="noopener noreferrer">{m[2]}</a>);
      else out.push(m[2]);
    }
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}
function Rich({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = (k: number) => {
    if (list.length) blocks.push(<ul key={`u${k}`}>{list.map((l, i) => <li key={i}>{inline(l, `u${k}-${i}`)}</li>)}</ul>);
    list = [];
  };
  text.replace(/\r/g, '').split('\n').forEach((line, i) => {
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line) ?? /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (bullet) list.push(bullet[1]);
    else {
      flush(i);
      if (line.trim()) blocks.push(<p key={`p${i}`}>{inline(line.replace(/^#+\s*/, ''), `p${i}`)}</p>);
    }
  });
  flush(-1);
  return <>{blocks}</>;
}

const textOf = (t: Turn) => t.content.filter((b) => b.type === 'text').map((b) => String(b.text)).join('\n').trim();

export function Agent({ on, me, task, examples }: { on: boolean; me: { id: string; first: string }; task: { id: string; title: string } | null; examples: Example[] }) {
  const key = `jw-agent:${me.id}:${task?.id ?? ''}`;
  const [history, setHistory] = useState<Turn[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [files, setFiles] = useState<File[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<'' | 'think' | 'read' | 'do'>('');
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [turns, setTurns] = useState(0); // answers received so far on this page; tests wait on it
  const picker = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);

  // The conversation is kept in this browser, so it survives a reload. Storage can be missing or full: then it simply is not kept.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const s = JSON.parse(raw) as Saved;
        setHistory(s.history ?? []);
        setItems(s.items ?? []);
        setProposals(s.proposals ?? []);
      }
    } catch {}
    setLoaded(true);
  }, [key]);
  useEffect(() => {
    if (!loaded) return;
    try {
      if (history.length || items.length) localStorage.setItem(key, JSON.stringify({ history, items, proposals } satisfies Saved));
      else localStorage.removeItem(key);
    } catch {}
  }, [loaded, key, history, items, proposals]);
  useEffect(() => {
    if (items.length || busy) end.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [items.length, proposals.length, busy]);

  async function talk(body: { text?: string; files?: File[]; decisions?: Record<string, string> }) {
    setError('');
    const sent = body.files ?? [];
    const form = new FormData();
    form.set('history', JSON.stringify(history));
    form.set('text', body.text ?? '');
    form.set('decisions', JSON.stringify(body.decisions ?? {}));
    if (task && !history.length) form.set('taskId', task.id);
    sent.forEach((f) => form.append('files', f));
    const before = history.length;
    setBusy(body.decisions ? 'do' : sent.length ? 'read' : 'think');
    try {
      const res = await fetch('/api/agent', { method: 'POST', body: form });
      const out = (await res.json().catch(() => ({}))) as { history?: Turn[]; proposals?: Proposal[]; done?: Done[]; error?: string };
      if (!res.ok || !out.history) throw new Error(out.error ?? 'Claude did not answer. Try again.');
      const fresh = out.history.slice(out.history.length >= before ? before : 0).filter((t) => t.role === 'assistant').map(textOf).filter(Boolean);
      setItems((list) => [
        ...list,
        ...(out.done ?? []).map((d): Item => ({ who: 'done', ok: d.ok, text: d.ok ? `Done: ${d.text}` : `Not done: ${d.text}` })),
        ...fresh.map((t): Item => ({ who: 'agent', text: t })),
      ]);
      setHistory(out.history);
      setProposals(out.proposals ?? []);
      setSkip(new Set());
      if (out.error) {
        setError(out.error);
        // The message did not get through: it goes back in the box to send again.
        if (out.history.length === before && body.text !== undefined && !body.decisions) markFailed(body.text);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Claude did not answer. Try again.');
      if (!body.decisions) markFailed(body.text ?? '');
    }
    setBusy('');
    setTurns((n) => n + 1);
  }
  function markFailed(t: string) {
    setItems((list) => {
      const copy = [...list];
      for (let i = copy.length - 1; i >= 0; i--) {
        const it = copy[i];
        if (it.who === 'me') {
          copy[i] = { ...it, failed: true };
          break;
        }
      }
      return copy;
    });
    setText(t);
  }

  function send(raw = text) {
    const t = raw.trim();
    if ((!t && !files.length) || busy) return;
    if (files.reduce((n, f) => n + f.size, 0) > MAX_BYTES) return setError('The files add up to more than 4 MB. Send fewer or smaller files at a time.');
    if (proposals.length) setItems((list) => [...list, { who: 'note', text: 'The changes Claude proposed were left undone.' }]);
    setItems((list) => [...list, { who: 'me', text: t, files: files.map((f) => f.name) }]);
    const sending = files;
    setText('');
    setFiles([]);
    setProposals([]);
    void talk({ text: t, files: sending });
  }
  function decide(all: boolean) {
    if (busy) return;
    const decisions = Object.fromEntries(proposals.map((p) => [p.id, all && !skip.has(p.id) ? 'yes' : 'no']));
    const yes = Object.values(decisions).filter((v) => v === 'yes').length;
    setItems((list) => [...list, { who: 'note', text: yes ? `You chose to do ${yes === proposals.length ? (yes === 1 ? 'it' : `all ${yes}`) : `${yes} of ${proposals.length}`}.` : 'You cancelled the proposed changes.' }]);
    setProposals([]);
    void talk({ decisions });
  }
  function addFiles(list: FileList | null) {
    if (!list) return;
    const picked = [...files, ...Array.from(list)].slice(0, 5);
    const big = picked.find((f) => f.size > MAX_BYTES);
    if (big) setError(`${big.name} is larger than 4 MB.`);
    else setError(list.length + files.length > 5 ? 'Up to 5 files at a time.' : '');
    setFiles(picked.filter((f) => f.size <= MAX_BYTES));
    box.current?.focus();
  }
  function example(e: Example['items'][number]) {
    if (e.send) return send(e.text);
    setText(e.text);
    if (e.attach) picker.current?.click();
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(e.text.length, e.text.length);
    });
  }
  function restart() {
    setHistory([]);
    setItems([]);
    setProposals([]);
    setFiles([]);
    setText('');
    setError('');
  }

  const empty = !items.length && !busy;
  return (
    <div className="ag">
      <section className="folder ag-head">
        <div>
          <h1>Ask Claude</h1>
          <p>
            {task ? <>About the task <Link href={`/?task=${task.id}`}>{task.title}</Link>. </> : null}
            Ask about any task, client, person or number in the app, have it make changes for you, or give it a file to read. Nothing changes until you press Do it.
          </p>
        </div>
        {items.length > 0 && (
          <details className="ag-new">
            <summary className="btn ghost sm">New conversation</summary>
            <div className="ag-pop glass">
              <p>Clear this conversation? Changes already made in the app stay.</p>
              <div className="formacts">
                <button type="button" className="btn sm" onClick={(e) => { restart(); (e.currentTarget.closest('details') as HTMLDetailsElement).open = false; }}>Clear it</button>
                <button type="button" className="btn ghost sm" onClick={(e) => { (e.currentTarget.closest('details') as HTMLDetailsElement).open = false; }}>Cancel</button>
              </div>
            </div>
          </details>
        )}
      </section>

      {!on && <p className="glass ag-off">Ask Claude is not switched on yet. An admin adds ANTHROPIC_API_KEY to the app on Vercel, then redeploys.</p>}

      <section className={`glass ag-talk${empty ? ' first' : ''}`} aria-live="polite" aria-busy={!!busy} data-turns={turns}>
        {empty && (
          <div className="ag-start">
            <p className="ag-hello">Hi {me.first}. Here is what I can do. Pick one, or type your own below.</p>
            <div className="ag-groups">
              {examples.map((g) => (
                <div key={g.group} className="ag-group">
                  <h2>{g.group}</h2>
                  {g.items.map((e) => (
                    <button key={e.text} type="button" className="ag-ex" onClick={() => example(e)} disabled={!on}>
                      {e.attach && <Clip />}
                      <span>{e.text.replace(/: $/, ': …').replace(/ that $/, ' that …')}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
            <p className="ag-small">Files: PDF, pictures, Word, Excel, PowerPoint, CSV and text, up to 5 at a time and 4 MB in all. Claude reads them, finds the task they belong to, asks what it needs to know and proposes the updates.</p>
          </div>
        )}
        {items.map((it, i) => (
          <Fragment key={i}>
            {it.who === 'me' && (
              <div className={`ag-me${it.failed ? ' failed' : ''}`}>
                {it.files.length > 0 && <p className="ag-files">{it.files.map((f) => <span key={f} className="chip"><Clip />{f}</span>)}</p>}
                {it.text && <p>{it.text}</p>}
                {it.failed && <small>Not sent</small>}
              </div>
            )}
            {it.who === 'agent' && <div className="ag-bot"><Rich text={it.text} /></div>}
            {it.who === 'done' && <p className={`ag-done ${it.ok ? 'ok' : 'no'}`}>{it.ok ? '✓' : '!'} {it.text}</p>}
            {it.who === 'note' && <p className="ag-note">{it.text}</p>}
          </Fragment>
        ))}
        {proposals.length > 0 && !busy && (
          <div className="ag-plan">
            <h2>{proposals.length === 1 ? 'Claude proposes this change' : `Claude proposes ${proposals.length} changes`}</h2>
            <ul>
              {proposals.map((p) => (
                <li key={p.id} className={skip.has(p.id) ? 'off' : ''}>
                  {proposals.length > 1 && (
                    <input type="checkbox" checked={!skip.has(p.id)} aria-label={`Include: ${p.title}`} onChange={() => setSkip((s) => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })} />
                  )}
                  <div>
                    <b>{p.title}</b>
                    {p.lines.map((l, j) => <span key={j}>{l}</span>)}
                  </div>
                </li>
              ))}
            </ul>
            <div className="formacts">
              <button type="button" className="btn primary" onClick={() => decide(true)} disabled={skip.size === proposals.length}>
                {proposals.length === 1 ? 'Do it' : skip.size ? `Do ${proposals.length - skip.size}` : 'Do all'}
              </button>
              <button type="button" className="btn ghost" onClick={() => decide(false)}>Cancel</button>
            </div>
          </div>
        )}
        {busy && (
          <p className="ag-wait">
            <i className="spin" aria-hidden="true" />
            {busy === 'read' ? 'Claude is reading the file…' : busy === 'do' ? 'Making the changes…' : 'Claude is looking through the app…'}
          </p>
        )}
        <div ref={end} />
      </section>

      {error && <p className="notice bad" role="alert">{error}</p>}

      <form className="glass ag-box" onSubmit={(e) => { e.preventDefault(); send(); }}>
        {files.length > 0 && (
          <p className="ag-files">
            {files.map((f, i) => (
              <span key={`${f.name}${i}`} className="chip">
                <Clip />{f.name} <small>{kb(f.size)}</small>
                <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}>×</button>
              </span>
            ))}
          </p>
        )}
        <textarea
          ref={box}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
          rows={2}
          maxLength={8000}
          placeholder={proposals.length ? 'Or tell Claude what to change instead' : task ? 'Ask about this task, or attach a file about it' : 'Ask about tasks, clients and people, or tell Claude what to do'}
          aria-label="Your message to Claude"
          disabled={!on}
        />
        <div className="ag-row">
          <label className="btn ghost sm ag-attach">
            <Clip /> Attach files
            <input ref={picker} type="file" multiple accept={ACCEPT} onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} disabled={!on || !!busy} />
          </label>
          <span className="ag-hint">Enter sends, Shift+Enter for a new line</span>
          {(text || files.length > 0) && !busy && <button type="button" className="btn ghost sm" onClick={() => { setText(''); setFiles([]); }}>Cancel</button>}
          <button className="btn primary" disabled={!on || !!busy || (!text.trim() && !files.length)}>Send</button>
        </div>
      </form>
    </div>
  );
}

function Clip() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 11.5l-8.6 8.6a5 5 0 0 1-7-7l8.6-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l8-8" />
    </svg>
  );
}
