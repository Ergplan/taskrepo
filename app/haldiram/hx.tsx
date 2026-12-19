'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import './speed.css';

type Row = Record<string, string>;
const VOICE = false;
type Turn = { role: 'user' | 'assistant'; text: string; voice?: boolean };

// Uploads files to a task. Files go straight to the server and the page refreshes when they are saved.
export function Uploader({ taskId }: { taskId: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const send = async () => {
    const files = Array.from(input.current?.files ?? []);
    if (!files.length) return setMsg({ ok: false, text: 'Choose a file first.' });
    const big = files.find((f) => f.size > 4 * 1024 * 1024);
    if (big) return setMsg({ ok: false, text: `${big.name} is larger than 4 MB.` });
    const form = new FormData();
    form.set('task', taskId);
    files.slice(0, 5).forEach((f) => form.append('files', f));
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/haldiram/files', { method: 'POST', body: form });
      const out = (await res.json().catch(() => ({}))) as { error?: string; saved?: string[] };
      if (!res.ok) setMsg({ ok: false, text: out.error ?? 'The upload did not work. Try again.' });
      else {
        setMsg({ ok: true, text: `Uploaded ${out.saved?.join(', ')}.` });
        if (input.current) input.current.value = '';
        setPicked([]);
        router.refresh();
      }
    } catch {
      setMsg({ ok: false, text: 'The upload did not reach the server. Check your connection and try again.' });
    }
    setBusy(false);
  };
  return (
    <div className="uploader">
      <label className="pick">
        <input ref={input} type="file" multiple onChange={(e) => setPicked(Array.from(e.target.files ?? []).map((f) => f.name))} />
        <span className="btn sm">Choose files</span>
        <small>{picked.length ? picked.join(', ') : 'Up to 5 files, 4 MB each'}</small>
      </label>
      {picked.length > 0 && (
        <span className="formacts">
          <button type="button" className="btn accent sm" onClick={send} disabled={busy}>{busy ? 'Uploading…' : 'Upload'}</button>
          <button type="button" className="btn ghost sm" disabled={busy} onClick={() => { if (input.current) input.current.value = ''; setPicked([]); setMsg(null); }}>Cancel</button>
        </span>
      )}
      {msg && <p className={`notice ${msg.ok ? 'good' : 'bad'}`} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p>}
    </div>
  );
}

const QUICK = ['What is late?', 'What is due this week?', 'What is waiting on Haldiram?', 'Battery and UPS tasks by plant', 'What did jouleWise promise for B-1?'];
const COLS: [string, string][] = [['plant', 'Plant'], ['category', 'Category'], ['task', 'Task'], ['status', 'Status'], ['with', 'With'], ['owner', 'Owner'], ['nextMilestone', 'Next milestone'], ['nextMilestoneDue', 'Date']];

// The agent: type or talk. Each answer comes with the table of tasks it found, which can be exported.
export function Agent({ ai, plants }: { ai: boolean; plants: string[] }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [voice, setVoice] = useState<'off' | 'starting' | 'on'>('off');
  const [err, setErr] = useState('');
  const rtc = useRef<{ pc: RTCPeerConnection; dc: RTCDataChannel; mic: MediaStream; audio: HTMLAudioElement } | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [turns]);
  useEffect(() => {
    return () => stop();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const ask = async (text: string) => {
    const question = text.trim();
    if (!question || busy) return;
    setErr('');
    setQ('');
    const history = turns.filter((t) => !t.voice).map(({ role, text }) => ({ role, text }));
    setTurns((t) => [...t, { role: 'user', text: question }]);
    setBusy(true);
    try {
      const res = await fetch('/api/haldiram/ask', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ q: question, history }) });
      const out = (await res.json()) as { answer?: string; rows?: Row[]; error?: string };
      if (!res.ok) throw new Error(out.error ?? 'No answer.');
      setTurns((t) => [...t, { role: 'assistant', text: out.answer ?? '' }]);
      setRows(out.rows ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'The question did not go through. Try again.');
    }
    setBusy(false);
  };

  // Voice: a WebRTC call to OpenAI's Realtime API with a short-lived key from our server. When the model wants data,
  // it calls find_tasks; we run it on our server and pass the result back, and show the same table here.
  async function start() {
    setErr('');
    setVoice('starting');
    try {
      const tok = await fetch('/api/haldiram/voice', { method: 'POST' });
      const out = (await tok.json()) as { key?: string; error?: string };
      if (!tok.ok || !out.key) throw new Error(out.error ?? 'Voice did not start.');
      const pc = new RTCPeerConnection();
      const audio = new Audio();
      audio.autoplay = true;
      pc.ontrack = (e) => { audio.srcObject = e.streams[0]; };
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      pc.addTrack(mic.getTracks()[0], mic);
      const dc = pc.createDataChannel('oai-events');
      dc.addEventListener('message', (e) => onEvent(JSON.parse(e.data)));
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const sdp = await fetch('https://api.openai.com/v1/realtime/calls', { method: 'POST', body: offer.sdp, headers: { authorization: `Bearer ${out.key}`, 'content-type': 'application/sdp' } });
      if (!sdp.ok) throw new Error('The voice service did not answer.');
      await pc.setRemoteDescription({ type: 'answer', sdp: await sdp.text() });
      rtc.current = { pc, dc, mic, audio };
      pc.onconnectionstatechange = () => { if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) stop(); };
      setVoice('on');
      setTurns((t) => [...t, { role: 'assistant', text: 'Listening. Ask about any plant, category, owner or date.', voice: true }]);
    } catch (e) {
      stop();
      setErr(e instanceof DOMException && e.name === 'NotAllowedError' ? 'The browser did not allow the microphone. Allow it in the address bar and try again.' : e instanceof Error ? e.message : 'Voice did not start.');
    }
  }
  function stop() {
    const r = rtc.current;
    rtc.current = null;
    r?.mic.getTracks().forEach((t) => t.stop());
    r?.dc.close();
    r?.pc.close();
    if (r) r.audio.srcObject = null;
    setVoice('off');
  }
  async function onEvent(ev: Record<string, unknown>) {
    const r = rtc.current;
    if (ev.type === 'response.function_call_arguments.done' && r) {
      let args = {};
      try { args = JSON.parse(String(ev.arguments ?? '{}')); } catch {}
      const res = await fetch('/api/haldiram/query', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(args) });
      const out = (await res.json()) as { rows?: Row[]; forModel?: string };
      setRows(out.rows ?? []);
      r.dc.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: ev.call_id, output: out.forModel ?? '{"count":0}' } }));
      r.dc.send(JSON.stringify({ type: 'response.create' }));
    } else if (ev.type === 'conversation.item.input_audio_transcription.completed' && ev.transcript) {
      setTurns((t) => [...t, { role: 'user', text: String(ev.transcript), voice: true }]);
    } else if (ev.type === 'response.output_audio_transcript.done' && ev.transcript) {
      setTurns((t) => [...t, { role: 'assistant', text: String(ev.transcript), voice: true }]);
    } else if (ev.type === 'error') {
      setErr(String((ev.error as { message?: string })?.message ?? 'The voice service reported an error.'));
    }
  }

  const ids = (rows ?? []).map((r) => r.id).join(',');
  return (
    <div className="agent">
      <div className="thread" aria-live="polite">
        {turns.length === 0 && (
          <div className="intro">
            <p>Ask in plain words. For example, “what is pending with Haldiram at {plants[0] ?? 'A-11'}”, or “show every battery task with its next date”.</p>
            {!ai && <p className="hint">The AI assistant is not switched on yet, so questions are answered by a plain search. An admin adds OPENAI_API_KEY to the app on Vercel to turn on full answers.</p>}
          </div>
        )}
        {turns.map((t, i) => (
          <p key={i} className={`turn ${t.role}`}>
            {t.voice && <span className="v" aria-label="spoken">●</span>}
            {t.text}
          </p>
        ))}
        {busy && <p className="turn assistant thinking">Looking through the tasks…</p>}
        <div ref={end} />
      </div>
      <div className="quick">{QUICK.map((x) => <button key={x} type="button" className="chip" onClick={() => ask(x)} disabled={busy}>{x}</button>)}</div>
      <form className="askbar" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about tasks, plants, owners or dates" aria-label="Your question" maxLength={800} />
        <button className="btn accent" disabled={busy || !q.trim()}>Ask</button>
        {q && <button type="button" className="btn ghost" onClick={() => setQ('')}>Cancel</button>}
        {/* Voice is switched off for now; set VOICE to true to bring the Talk button back. */}
        {VOICE && (
          <button type="button" className={`btn mic ${voice}`} disabled={!ai || voice === 'starting'} onClick={() => (voice === 'on' ? stop() : start())} aria-pressed={voice === 'on'} title={ai ? '' : 'Voice needs the OpenAI key on the server'}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
            {voice === 'on' ? 'Stop talking' : voice === 'starting' ? 'Connecting…' : 'Talk'}
          </button>
        )}
      </form>
      {err && <p className="notice bad" role="alert">{err}</p>}
      {rows && (
        <section className="result">
          <header>
            <h3>{rows.length} {rows.length === 1 ? 'task' : 'tasks'} found</h3>
            {rows.length > 0 && (
              <p className="exp">
                Export:
                <a download href={`/api/haldiram/export?format=xlsx&ids=${ids}`}>Excel</a>
                <a download href={`/api/haldiram/export?format=csv&ids=${ids}`}>CSV</a>
                <a download href={`/api/haldiram/export?format=json&ids=${ids}`}>JSON</a>
                <a target="_blank" rel="noopener" href={`/api/haldiram/export?format=pdf&ids=${ids}`}>PDF</a>
              </p>
            )}
          </header>
          {rows.length > 0 && (
            <div className="scroll">
              <table className="hxtable">
                <thead><tr>{COLS.map(([, h]) => <th key={h}>{h}</th>)}</tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      {COLS.map(([k]) => <td key={k}>{k === 'task' ? <a href={`/haldiram?task=${r.id}`}>{r[k]}</a> : r[k]}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

// Opens the side panel the moment a task is clicked, with its title and an outline of what is coming, while its
// details load. It steps aside as soon as the real panel arrives (or after 20 seconds, if the page never answers).
export function PanelWait() {
  const task = useSearchParams().get('task') ?? '';
  const [wait, setWait] = useState<{ id: string; title: string } | null>(null);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[data-task]') as HTMLAnchorElement | null;
      if (!a || a.dataset.task === new URL(location.href).searchParams.get('task')) return;
      setWait({ id: a.dataset.task ?? '', title: a.dataset.title ?? '' });
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);
  useEffect(() => setWait(null), [task]);
  useEffect(() => {
    if (!wait) return;
    const t = setTimeout(() => setWait(null), 20000);
    return () => clearTimeout(t);
  }, [wait]);
  if (!wait) return null;
  return (
    <aside className="hxpanel hxwait" aria-busy="true" aria-label={`Opening ${wait.title}`}>
      <header>
        <p className="crumbs">Opening…</p>
        <h2>{wait.title}</h2>
      </header>
      <div className="sk sk-bar" />
      <div className="sk sk-road" />
      <div className="sk-grid"><div className="sk" /><div className="sk" /><div className="sk" /><div className="sk" /></div>
      <div className="sk sk-line" />
      <div className="sk sk-line short" />
    </aside>
  );
}
