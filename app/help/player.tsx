'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Chapter } from '../../lib/tutorial';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const sound = (c: Chapter, i: number) => `/api/help/voice/${c.id}/${c.steps[i].id}`;

// Plays one chapter's film with the narration for each step. The film has no sound of its own: the voice for a step
// starts when the film reaches it, and the film waits at the end of a step until the voice has finished the line, so
// the two stay together however long a line takes to say. With the voice off, or not available, the lines show as captions.
export function Player({ chapters, voice }: { chapters: Chapter[]; voice: boolean }) {
  const [ci, setCi] = useState(0);
  const [si, setSi] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [withVoice, setWithVoice] = useState(voice);
  const [voiceDown, setVoiceDown] = useState(false);
  const [now, setNow] = useState(0);
  const video = useRef<HTMLVideoElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  // What the player is doing right now, kept outside React so the frame loop always reads the latest.
  const at = useRef({ step: -1, said: true, holding: false, want: false, voice: voice, ended: false });
  const chapter = chapters[ci];
  const steps = chapter.steps;

  const say = useCallback((i: number) => {
    const a = audio.current, s = at.current;
    if (!a) return;
    a.pause();
    if (!s.voice) { s.said = true; return; }
    s.said = false;
    a.src = sound(chapter, i);
    a.play().catch(() => {});
    if (i + 1 < steps.length) { const next = new Audio(); next.preload = 'auto'; next.src = sound(chapter, i + 1); } // have the next line ready
  }, [chapter, steps.length]);

  const release = useCallback(() => {
    const s = at.current, v = video.current;
    s.said = true;
    if (!v) return;
    if (s.ended) { // the film is over and the last line has been said: on to the next chapter
      s.ended = false;
      if (ci + 1 < chapters.length) setCi(ci + 1);
      else { s.want = false; setPlaying(false); }
    } else if (s.holding) { s.holding = false; if (s.want) v.play().catch(() => {}); }
  }, [ci, chapters.length]);

  // A new chapter: start from its first step, and keep playing if the person was watching.
  useEffect(() => {
    const v = video.current, s = at.current;
    if (!v) return;
    s.step = -1; s.said = true; s.holding = false; s.ended = false;
    setSi(0); setNow(0);
    audio.current?.pause();
    v.load();
    if (s.want) v.play().catch(() => {});
  }, [ci]);

  // While playing, watch where the film is: start each step's line, and wait at the end of a step for the voice.
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      const v = video.current, s = at.current;
      if (v && !s.holding) {
        const t = v.currentTime;
        let i = 0;
        for (let k = 0; k < steps.length; k++) if (steps[k].from <= t + 0.03) i = k;
        if (i !== s.step) {
          if (!s.said && i === s.step + 1) { s.holding = true; v.pause(); } // the voice is still on the last line
          else { s.step = i; setSi(i); say(i); }
        }
        setNow(t);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, steps, say]);

  const play = () => {
    const v = video.current, a = audio.current, s = at.current;
    if (!v) return;
    s.want = true; setPlaying(true);
    if (!s.said && a?.src && a.paused) a.play().catch(() => {});
    if (!s.holding && !s.ended) v.play().catch(() => {});
  };
  const pause = () => {
    at.current.want = false; setPlaying(false);
    video.current?.pause(); audio.current?.pause();
  };
  const jump = (i: number) => {
    const v = video.current, s = at.current;
    if (!v) return;
    s.holding = false; s.ended = false; s.step = i; setSi(i);
    v.currentTime = steps[i].from; setNow(steps[i].from);
    s.want = true; setPlaying(true);
    say(i);
    v.play().catch(() => {});
  };
  const open = (i: number) => {
    at.current.want = true; setPlaying(true);
    if (i === ci) jump(0); else setCi(i);
  };
  const toggleVoice = () => {
    const on = !withVoice, s = at.current;
    setWithVoice(on); s.voice = on && !voiceDown;
    if (!on) { audio.current?.pause(); release(); }
  };
  const voiceFailed = () => {
    at.current.voice = false; setVoiceDown(true); release();
  };

  const total = chapter.seconds;
  return (
    <div className="tut-cols">
      <ol className="tut-list" aria-label="Chapters">
        {chapters.map((c, i) => (
          <li key={c.id}>
            <button type="button" className="tut-chap" aria-current={i === ci ? 'true' : undefined} onClick={() => open(i)}>
              <b>{c.title}</b>
              <span>{c.about}</span>
              <small>{clock(c.seconds)}{c.admin ? ', admins only' : ''}</small>
            </button>
          </li>
        ))}
      </ol>
      <section className="tut-stage" aria-label={chapter.title}>
        <div className="tut-screen">
          <video ref={video} src={`/api/help/clip/${chapter.id}`} muted playsInline preload="metadata" onClick={() => (playing ? pause() : play())}
            onEnded={() => { const s = at.current; s.ended = true; if (s.said) release(); }} />
          {!playing && <button type="button" className="tut-big" onClick={play} aria-label={`Play: ${chapter.title}`}><svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" /></svg></button>}
        </div>
        <audio ref={audio} preload="auto" onEnded={release} onError={() => { if (audio.current?.src) voiceFailed(); }} />
        <div className="tut-bar">
          <button type="button" className="btn accent sm" onClick={() => (playing ? pause() : play())}>{playing ? 'Pause' : 'Play'}</button>
          <div className="tut-track" role="group" aria-label="Steps of this chapter">
            {steps.map((s, i) => (
              <button key={s.id} type="button" className="tut-seg" style={{ flexGrow: Math.max(s.to - s.from, 1) }} aria-label={`Step ${i + 1} of ${steps.length}`} aria-current={i === si ? 'step' : undefined} onClick={() => jump(i)}>
                <i style={{ width: `${i < si ? 100 : i > si ? 0 : Math.min(100, Math.max(0, ((now - s.from) / Math.max(s.to - s.from, 0.1)) * 100))}%` }} />
              </button>
            ))}
          </div>
          <span className="tut-time">{clock(now)} / {clock(total)}</span>
          {voice && <button type="button" className="btn ghost sm" aria-pressed={withVoice && !voiceDown} onClick={toggleVoice} disabled={voiceDown}>{withVoice && !voiceDown ? 'Voice on' : 'Voice off'}</button>}
        </div>
        <p className="tut-say" aria-live="polite"><b>Step {si + 1} of {steps.length}.</b> {steps[si]?.say}</p>
        {voiceDown && <p className="tut-note">The voice could not be reached just now, so the film is playing with captions only. Reload the page to try the voice again.</p>}
        {!voice && <p className="tut-note">The voice is off because no OpenAI key is set for this copy of the app. The film plays with captions.</p>}
        <details className="tut-script">
          <summary>What is said in this chapter</summary>
          <ol>{steps.map((s, i) => <li key={s.id}><button type="button" onClick={() => jump(i)}>{s.say}</button></li>)}</ol>
        </details>
      </section>
    </div>
  );
}
