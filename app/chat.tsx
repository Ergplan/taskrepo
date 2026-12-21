'use client';

import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { File as Attached, Msg } from '../lib/chat';

const IDLE_MS = 3 * 60 * 1000;

// The team chat, Slack style: channels for clients and direct messages on the left, the conversation on the right,
// newest at the bottom. New messages arrive by asking the server every few seconds while the page is in view.
export type Room = { key: string; kind: 'client' | 'dm'; name: string; userId?: string; email?: string; phone?: string; active?: boolean };
type Over = Record<string, { unread: number; at: number; body: string; byId: string; files: number }>;
// `single` shows one conversation on its own, without the list on the left (a client's channel inside its folder).
type Props = { meId: string; rooms: Room[]; start: string; first: Msg[]; over: Over; people: Record<string, string>; tasks: Record<string, string>; single?: boolean };

const zone = 'Asia/Kolkata';
const dayOf = (at: number) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date(at));
const time = (at: number) => new Intl.DateTimeFormat('en-IN', { timeZone: zone, hour: 'numeric', minute: '2-digit' }).format(new Date(at));
function dayLabel(day: string) {
  const today = dayOf(Date.now());
  const yesterday = dayOf(Date.now() - 864e5);
  if (day === today) return 'Today';
  if (day === yesterday) return 'Yesterday';
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${day}T00:00:00Z`));
}
const size = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const initials = (name: string) => name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

// Links in a message become clickable; line breaks stay.
function Body({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  text.split(/(https?:\/\/[^\s<]+)/g).forEach((piece, i) => {
    if (/^https?:\/\//.test(piece)) parts.push(<a key={i} href={piece} target="_blank" rel="noopener noreferrer">{piece}</a>);
    else if (piece) parts.push(piece);
  });
  return <p className="body">{parts}</p>;
}

function Files({ files }: { files: Attached[] }) {
  return (
    <div className="files">
      {files.map((f) =>
        /^image\/(png|jpeg|gif|webp)$/.test(f.type) ? (
          <a key={f.id} href={`/api/file/${f.id}`} target="_blank" rel="noopener noreferrer" className="shot">
            <img src={`/api/file/${f.id}`} alt={f.name} loading="lazy" />
          </a>
        ) : (
          <a key={f.id} href={`/api/file/${f.id}`} target="_blank" rel="noopener noreferrer" className="file">
            <b>{f.name}</b>
            <small>{size(f.size)}</small>
          </a>
        ),
      )}
    </div>
  );
}

export function Chat({ meId, rooms, start, first, over: firstOver, people, tasks, single }: Props) {
  const [room, setRoom] = useState(start);
  const [msgs, setMsgs] = useState<Msg[]>(first);
  const [over, setOver] = useState<Over>(firstOver);
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [older, setOlder] = useState(first.length >= 80);
  const [open, setOpen] = useState(!!start);
  const [filter, setFilter] = useState('');
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const roomRef = useRef(room);
  roomRef.current = room;
  const current = rooms.find((r) => r.key === room);

  const read = useCallback((c: string) => {
    fetch('/api/chat/read', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ c }) }).catch(() => {});
    setOver((o) => (o[c]?.unread ? { ...o, [c]: { ...o[c], unread: 0 } } : o));
  }, []);

  // Opening a conversation loads its latest messages and marks it read.
  const openRoom = useCallback(async (key: string) => {
    setRoom(key);
    setOpen(true);
    setError('');
    atBottom.current = true;
    if (!single) history.replaceState(null, '', `/messages?c=${encodeURIComponent(key)}`);
    const res = await fetch(`/api/chat?c=${encodeURIComponent(key)}`);
    if (roomRef.current !== key) return;
    if (!res.ok) return setError((await res.json().catch(() => ({}))).error ?? 'This conversation could not be loaded.');
    const { msgs: list } = (await res.json()) as { msgs: Msg[] };
    setMsgs(list);
    setOlder(list.length >= 80);
    read(key);
  }, [read]);

  useEffect(() => {
    if (start) read(start);
  }, [start, read]);

  // While someone is using the page: new messages in this conversation every 4 seconds, unread counts every 30.
  // A page left open with nobody at it (no key, click, scroll or touch for 3 minutes, or the tab hidden) stops
  // asking, so the database can sleep; the next touch catches up at once.
  useEffect(() => {
    let stop = false;
    let lastUse = Date.now();
    const idle = () => document.hidden || Date.now() - lastUse > IDLE_MS;
    const tick = async () => {
      if (idle() || stop) return;
      const key = roomRef.current;
      if (!key) return;
      const last = msgsRef.current.at(-1)?.at ?? 0;
      try {
        const res = await fetch(`/api/chat?c=${encodeURIComponent(key)}&after=${last}`);
        if (!res.ok || roomRef.current !== key) return;
        const { msgs: fresh } = (await res.json()) as { msgs: Msg[] };
        if (fresh.length) {
          setMsgs((m) => [...m, ...fresh.filter((f) => !m.some((x) => x.id === f.id))]);
          if (document.hasFocus()) read(key);
        }
      } catch {}
    };
    const counts = async () => {
      if (idle() || stop || single) return;
      try {
        const res = await fetch('/api/chat/overview');
        if (res.ok) {
          const { channels } = (await res.json()) as { channels: Over };
          const key = roomRef.current;
          setOver(key && channels[key] ? { ...channels, [key]: { ...channels[key], unread: 0 } } : channels);
        }
      } catch {}
    };
    const a = setInterval(tick, 4000);
    const b = setInterval(counts, 30000);
    const wake = () => { if (!document.hidden) { lastUse = Date.now(); tick(); counts(); } };
    const used = () => {
      const was = idle();
      lastUse = Date.now();
      if (was && !document.hidden) { tick(); counts(); }
    };
    const uses = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll', 'focus'] as const;
    document.addEventListener('visibilitychange', wake);
    for (const e of uses) addEventListener(e, used, { passive: true, capture: true });
    return () => {
      stop = true;
      clearInterval(a);
      clearInterval(b);
      document.removeEventListener('visibilitychange', wake);
      for (const e of uses) removeEventListener(e, used, { capture: true });
    };
  }, [read, single]);
  const msgsRef = useRef(msgs);
  msgsRef.current = msgs;

  // Stay at the newest message when you were already there.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [msgs, room]);

  const loadOlder = async () => {
    const firstAt = msgs[0]?.at;
    if (!firstAt) return;
    const el = scroller.current;
    const before = el ? el.scrollHeight - el.scrollTop : 0;
    const res = await fetch(`/api/chat?c=${encodeURIComponent(room)}&before=${firstAt}`);
    if (!res.ok) return;
    const { msgs: list } = (await res.json()) as { msgs: Msg[] };
    setOlder(list.length >= 80);
    atBottom.current = false;
    setMsgs((m) => [...list, ...m]);
    requestAnimationFrame(() => { if (el) el.scrollTop = el.scrollHeight - before; });
  };

  const send = async () => {
    if (busy || (!text.trim() && !picked.length)) return;
    setBusy(true);
    setError('');
    const form = new FormData();
    form.set('c', room);
    form.set('text', text);
    for (const f of picked) form.append('files', f);
    try {
      const res = await fetch('/api/chat', { method: 'POST', body: form });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error ?? 'Not sent. Try again.');
      atBottom.current = true;
      setMsgs((m) => (m.some((x) => x.id === out.msg.id) ? m : [...m, out.msg]));
      setText('');
      setPicked([]);
      setOver((o) => ({ ...o, [room]: { unread: 0, at: out.msg.at, body: out.msg.body, byId: meId, files: out.msg.files.length } }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Not sent. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const pick = (list: FileList | null) => {
    if (!list) return;
    const add = [...list];
    const big = add.find((f) => f.size > 4 * 1024 * 1024);
    if (big) setError(`${big.name} is larger than 4 MB. Share a link to it instead.`);
    setPicked((p) => [...p, ...add.filter((f) => f.size <= 4 * 1024 * 1024)].slice(0, 5));
  };

  const needle = filter.trim().toLowerCase();
  const shown = (kind: Room['kind']) =>
    rooms
      .filter((r) => r.kind === kind && (!needle || r.name.toLowerCase().includes(needle)))
      .sort((a, b) => (kind === 'dm' ? (over[b.key]?.at ?? 0) - (over[a.key]?.at ?? 0) || a.name.localeCompare(b.name) : a.name.localeCompare(b.name)));

  // Messages grouped by day; a run of messages from one person within 5 minutes shares one name line.
  const lines = useMemo(() => {
    const out: ReactNode[] = [];
    let day = '';
    let prev: Msg | undefined;
    for (const m of msgs) {
      const d = dayOf(m.at);
      if (d !== day) {
        out.push(<li key={`d-${d}`} className="day"><span>{dayLabel(d)}</span></li>);
        day = d;
        prev = undefined;
      }
      const joined = prev && prev.byId === m.byId && m.at - prev.at < 5 * 60e3 && prev.kind === m.kind && m.kind === 'msg';
      const name = m.byId === meId ? 'You' : people[m.byId] ?? 'Someone';
      out.push(
        <li key={m.id} className={`line${joined ? ' joined' : ''}${m.kind === 'comment' ? ' comment' : ''}`}>
          {!joined && <span className="avatar" aria-hidden="true">{initials(people[m.byId] ?? '?')}</span>}
          <div>
            {!joined && (
              <p className="who-line">
                <b>{name}</b> <time>{time(m.at)}</time>
                {m.kind === 'comment' && <span className="meta"> commented on a task</span>}
              </p>
            )}
            {m.taskId && tasks[m.taskId] && <Link className="chip task-chip" href={`/?task=${m.taskId}`}>{tasks[m.taskId]}</Link>}
            {m.body && <Body text={m.body} />}
            {m.files.length > 0 && <Files files={m.files} />}
          </div>
          {joined && <time className="side-time">{time(m.at)}</time>}
        </li>,
      );
      prev = m;
    }
    return out;
  }, [msgs, people, tasks, meId]);

  const roomLink = (r: Room) => {
    const o = over[r.key];
    return (
      <li key={r.key}>
        <button type="button" onClick={() => openRoom(r.key)} aria-current={r.key === room ? 'page' : undefined} className={o?.unread ? 'unread' : undefined}>
          {r.kind === 'client' ? <span className="hash" aria-hidden="true">#</span> : <span className="avatar sm" aria-hidden="true">{initials(r.name)}</span>}
          <span className="room-name">{r.name}</span>
          {o?.unread ? <b className="badge">{o.unread}</b> : null}
        </button>
      </li>
    );
  };

  return (
    <div className={`chatapp${single ? ' single' : ''}`} data-open={open ? 'room' : 'list'}>
      {!single && <aside className="rooms">
        <input type="search" placeholder="Find a channel or person" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Find a channel or person" />
        <p className="roomhead">Client channels</p>
        <ul>{shown('client').map(roomLink)}</ul>
        <p className="roomhead">Direct messages</p>
        <ul>{shown('dm').map(roomLink)}</ul>
      </aside>}
      <section className="room" aria-label={current?.name ?? 'Conversation'}>
        {current ? (
          <>
            <header className="room-top">
              {!single && <button type="button" className="btn ghost sm back" onClick={() => setOpen(false)}>All conversations</button>}
              <h2>{single ? `${current.name} chat` : current.kind === 'client' ? `# ${current.name}` : current.name}</h2>
              <p className="meta">
                {single ? (
                  <>The team&apos;s messages about {current.name}, with comments on its tasks. <Link href={`/messages?c=${encodeURIComponent(current.key)}`}>Open in Messages</Link></>
                ) : current.kind === 'client' ? (
                  <>Everyone on the team can read and write here. Comments on {current.name} tasks show up too. <Link href={`/?project=${encodeURIComponent(current.name)}`}>Open {current.name} tasks</Link></>
                ) : (
                  <>Only you and {current.name.split(' ')[0]} can see this.{current.phone || current.email ? ' ' : ''}
                    {current.phone && <a href={`https://wa.me/${current.phone}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
                    {current.phone && current.email ? ', ' : ''}
                    {current.email && <a href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(current.email)}`} target="_blank" rel="noopener noreferrer">Gmail</a>}
                  </>
                )}
              </p>
            </header>
            <div className="scroll" ref={scroller} onScroll={(e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}>
              {older && <button type="button" className="btn ghost sm earlier" onClick={loadOlder}>Show earlier messages</button>}
              {msgs.length === 0 ? (
                <p className="meta empty-room">{current.kind === 'client' ? `No messages in #${current.name} yet. Say what the team should know.` : `No messages with ${current.name.split(' ')[0]} yet.`}</p>
              ) : (
                <ol className="lines">{lines}</ol>
              )}
            </div>
            {current.kind === 'dm' && current.active === false ? (
              <p className="meta composer-off">{current.name} is deactivated and cannot get messages.</p>
            ) : (
              <form className="composer" onSubmit={(e) => { e.preventDefault(); send(); }}>
                {picked.length > 0 && (
                  <ul className="picked">
                    {picked.map((f, i) => (
                      <li key={`${f.name}-${i}`}>
                        {f.name} <small>{size(f.size)}</small>
                        <button type="button" className="x" aria-label={`Remove ${f.name}`} onClick={() => setPicked((p) => p.filter((_, j) => j !== i))}>×</button>
                      </li>
                    ))}
                  </ul>
                )}
                {error && <p className="notice bad" role="alert">{error}</p>}
                <div className="compose-row">
                  <label className="btn ghost attach" title="Attach files, up to 4 MB each">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l9.2-9.2a3.3 3.3 0 0 1 4.7 4.7l-9.2 9.2a1.7 1.7 0 0 1-2.4-2.4l8.5-8.5" /></svg>
                    <span className="sr">Attach files</span>
                    <input type="file" multiple onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
                  </label>
                  <textarea
                    rows={1}
                    value={text}
                    placeholder={current.kind === 'client' ? `Message #${current.name}` : `Message ${current.name}`}
                    aria-label="Message"
                    maxLength={4000}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
                  />
                  <button className="btn primary" disabled={busy || (!text.trim() && !picked.length)} aria-busy={busy}>{busy ? 'Sending…' : 'Send'}</button>
                </div>
                <p className="hint">Enter sends. Shift+Enter starts a new line.</p>
              </form>
            )}
          </>
        ) : (
          <p className="meta empty-room">Pick a channel or a person on the left.</p>
        )}
      </section>
    </div>
  );
}
