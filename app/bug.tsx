'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { catchBug } from './more';

type Target = { id: string; title: string } | null;
type Props = { target: Target; stealth: boolean; points: number; leaders: { name: string; points: number }[] };

// The task bug: it scuttles over the page, says which of your tasks it is crawling on, and hides
// (stealth) while you have tasks due today or overdue. Grab it and drop it in the bin for points.
// It moves with transforms only, pauses when the tab is hidden, and slows down for reduced motion.
export function TaskBug({ target, stealth, points: start, leaders }: Props) {
  const bug = useRef<HTMLButtonElement>(null);
  const bin = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(true);
  const [points, setPoints] = useState(start);
  const [say, setSay] = useState('');
  const [sayAt, setSayAt] = useState({ x: 0, y: 0 });
  const [toast, setToast] = useState('');
  const [held, setHeld] = useState(false);
  const [away, setAway] = useState(false);
  const live = useRef({ x: 120, y: 260, tx: 400, ty: 300, angle: 0, held: false, seen: true, visible: false, phaseEnd: 0 });

  useEffect(() => {
    try {
      if (localStorage.getItem('jw_bug') === 'off') setOn(false);
    } catch {}
  }, []);

  useEffect(() => {
    if (!on || away) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const speed = stealth ? 430 : 260;
    const s = live.current;
    // With reduced motion the bug does not crawl: it waits, visible, just above the bin.
    if (calm) {
      s.x = innerWidth - 120;
      s.y = innerHeight - 150;
      s.seen = true;
      if (bug.current) bug.current.style.transform = `translate3d(${s.x}px, ${s.y}px, 0)`;
      return;
    }
    const pick = () => {
      s.tx = 20 + Math.random() * (innerWidth - 80);
      s.ty = 80 + Math.random() * (innerHeight - 160);
    };
    pick();
    let last = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const el = bug.current;
      if (el && !s.held && !document.hidden) {
        const dx = s.tx - s.x;
        const dy = s.ty - s.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 12 || Math.random() < 0.004) pick();
        else {
          s.x += (dx / dist) * speed * dt;
          s.y += (dy / dist) * speed * dt;
          s.angle = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
        }
        // Stealth: mostly invisible, flashing into view now and then.
        if (stealth) {
          if (now > s.phaseEnd) {
            s.visible = !s.visible;
            s.phaseEnd = now + (s.visible ? 700 + Math.random() * 500 : 1800 + Math.random() * 2200);
          }
          s.seen = s.visible;
        } else s.seen = true;
        el.style.transform = `translate3d(${s.x}px, ${s.y}px, 0) rotate(${s.angle}deg)`;
        el.style.opacity = s.seen ? '1' : '0.07';
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [on, away, stealth]);

  // Every so often the bug says which task it is on.
  useEffect(() => {
    if (!on || away || !target) return;
    const talk = () => {
      const s = live.current;
      setSayAt({ x: Math.min(innerWidth - 300, Math.max(10, s.x - 120)), y: Math.max(70, s.y - 70) });
      setSay(stealth ? `Psst. I'm crawling on "${target.title}". Finish it and you'll see me.` : `I'm crawling on "${target.title}"!`);
      setTimeout(() => setSay(''), 4200);
    };
    const first = setTimeout(talk, 2500);
    const every = setInterval(talk, 14000);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, [on, away, target, stealth]);

  const grab = (e: React.PointerEvent<HTMLButtonElement>) => {
    const s = live.current;
    if (!s.seen) return; // too quick: it was not there
    e.preventDefault();
    s.held = true;
    setHeld(true);
    bug.current!.setPointerCapture(e.pointerId);
    bug.current!.style.opacity = '1';
  };
  const drag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const s = live.current;
    if (!s.held) return;
    s.x = e.clientX - 22;
    s.y = e.clientY - 22;
    bug.current!.style.transform = `translate3d(${s.x}px, ${s.y}px, 0) rotate(${s.angle}deg) scale(1.15)`;
  };
  const drop = async (e: React.PointerEvent<HTMLButtonElement>) => {
    const s = live.current;
    if (!s.held) return;
    s.held = false;
    setHeld(false);
    const box = bin.current?.getBoundingClientRect();
    const inBin = box && e.clientX >= box.left - 20 && e.clientX <= box.right + 20 && e.clientY >= box.top - 20 && e.clientY <= box.bottom + 20;
    if (!inBin) {
      setToast('It wriggled free. Drop it in the bin.');
      setTimeout(() => setToast(''), 2200);
      return;
    }
    setAway(true);
    setSay('');
    const result = await catchBug().catch(() => null);
    if (result?.ok) {
      setToast(`Squashed! You have ${result.points} bug points.`);
      setPoints(result.points);
    } else setToast('Caught, but bugs only count once every 20 seconds.');
    setTimeout(() => setToast(''), 3000);
    setTimeout(() => {
      s.x = Math.random() < 0.5 ? -40 : innerWidth + 10;
      s.y = 120 + Math.random() * (innerHeight - 240);
      setAway(false);
    }, 25000);
  };

  const toggle = () => {
    const next = !on;
    setOn(next);
    try {
      localStorage.setItem('jw_bug', next ? 'on' : 'off');
    } catch {}
  };

  return (
    <>
      {on && !away && (
        <button
          ref={bug}
          type="button"
          className={`taskbug${held ? ' held' : ''}`}
          aria-label="The task bug. Drag it to the bin."
          onPointerDown={grab}
          onPointerMove={drag}
          onPointerUp={drop}
          onPointerCancel={() => {
            live.current.held = false;
            setHeld(false);
          }}
        >
          <svg viewBox="0 0 44 44" width="44" height="44" aria-hidden="true">
            <g stroke="#2d2a26" strokeWidth="2" strokeLinecap="round" fill="none">
              <path d="M13 17l-7-4M13 23H5M13 29l-7 4M31 17l7-4M31 23h8M31 29l7 4M18 9l-3-5M26 9l3-5" />
            </g>
            <ellipse cx="22" cy="12" rx="6" ry="5" fill="#3b352f" />
            <ellipse cx="22" cy="26" rx="10" ry="13" fill="#7a5a3a" />
            <path d="M22 13v26" stroke="#3b352f" strokeWidth="1.6" />
            <ellipse cx="17.5" cy="22" rx="2.4" ry="3.2" fill="#e9d9c0" opacity=".55" />
            <ellipse cx="26.5" cy="30" rx="2" ry="2.6" fill="#e9d9c0" opacity=".45" />
          </svg>
        </button>
      )}
      {say && target && (
        <Link className="bugsay" href={`/?task=${target.id}&layout=list`} style={{ transform: `translate3d(${sayAt.x}px, ${sayAt.y}px, 0)` }}>
          {say}
        </Link>
      )}
      <div ref={bin} className={`bugbin${held ? ' ready' : ''}`}>
        <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
          <path d="M8 10h16l-1.6 17H9.6z" fill="rgba(120,130,150,.35)" stroke="#4b5266" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M6 10h20M13 6h6" stroke="#4b5266" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
        <div>
          <strong>{points}</strong> bug points
          {on ? (stealth ? <small>The bug is hiding until your due tasks are done</small> : <small>Drag the bug here</small>) : <small>The bug is off</small>}
        </div>
        <details>
          <summary aria-label="Top bug catchers and settings">⋯</summary>
          <div className="bugmenu">
            <p>Top bug catchers</p>
            <ol>
              {leaders.length ? leaders.map((l) => <li key={l.name}>{l.name}, {l.points}</li>) : <li>No one yet</li>}
            </ol>
            <button type="button" className="btn sm" onClick={toggle}>{on ? 'Turn the bug off' : 'Bring the bug back'}</button>
          </div>
        </details>
      </div>
      {toast && <p className="bugtoast" role="status">{toast}</p>}
    </>
  );
}
