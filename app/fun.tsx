'use client';

import { useEffect, useRef, useState } from 'react';

// Motion for the Lively look. Every moving piece is a plain element moved with a transform (the drawings
// inside stay still), and all of it stops while off screen, so scrolling a long list costs nothing extra.
function useOnScreen<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const watch = new IntersectionObserver(([entry]) => { el.dataset.idle = entry.isIntersecting ? '0' : '1'; });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return ref;
}

const suits = ['#ffd84d', '#ff8fa3', '#8be0a0', '#ffb86b', '#c9b3ff', '#ffffff'];
const faces = ['#f3c9a5', '#c98f62', '#8d5a3b', '#e0ac82'];

function Worker({ n }: { n: number }) {
  return (
    <i className="worker" aria-hidden="true" style={{ animationDelay: `${-n * 0.17}s` }}>
      <svg width="24" height="34" viewBox="0 0 24 34">
        <rect x="7" y="22" width="4" height="12" rx="2" fill="#17223b" />
        <rect x="13" y="22" width="4" height="12" rx="2" fill="#17223b" />
        <rect x="5" y="12" width="14" height="13" rx="5" fill={suits[n % suits.length]} />
        <circle cx="12" cy="8" r="5" fill={faces[n % faces.length]} />
        <path d="M6 7a6 6 0 0 1 12 0h2v2H4V7z" fill="#f2a23c" />
      </svg>
    </i>
  );
}

// A small crew walks a banner across the screen. Each pass carries the next message.
export function Parade({ lines }: { lines: string[] }) {
  const ref = useOnScreen<HTMLDivElement>();
  const [at, setAt] = useState(0);
  return (
    <div className="parade" ref={ref}>
      <div className="march" onAnimationIteration={(event) => event.target === event.currentTarget && setAt((n) => (n + 1) % lines.length)}>
        <Worker n={0} />
        <Worker n={1} />
        <span className="banner">{lines[at % lines.length]}</span>
        <Worker n={2} />
        <Worker n={3} />
        <Worker n={4} />
        <Worker n={5} />
      </div>
    </div>
  );
}

const shapes = [
  'M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z',
  'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm-1.4 14.2l-4-4 1.6-1.6 2.4 2.4 5.2-5.2 1.6 1.6z',
  'M12 21s-8-5.3-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.7-8 11-8 11z',
  'M5 3h2v18H5zM8 4h11l-2.5 4L19 12H8z',
  'M13 2L4 14h6l-1 8 9-12h-6z',
  'M7 3h10v2h3v3a4 4 0 0 1-4 4 5 5 0 0 1-3 2.6V18h3v3H8v-3h3v-3.4A5 5 0 0 1 8 12a4 4 0 0 1-4-4V5h3zm-1 4v1a2 2 0 0 0 1 1.7V7zm12 0h-1v2.7A2 2 0 0 0 18 8z',
  'M12 2c3 2 5 6 5 10l2 3v4l-4-2H9l-4 2v-4l2-3c0-4 2-8 5-10zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  'M12 2a6 7 0 0 1 6 7c0 3.5-2.6 6.3-5 7l1 2h-4l1-2c-2.4-.7-5-3.5-5-7a6 7 0 0 1 6-7z',
];

// A cluster of drifting icons beside the headline.
export function Floaters() {
  const ref = useOnScreen<HTMLDivElement>();
  return (
    <div className="floaters" ref={ref} aria-hidden="true">
      {shapes.map((d, i) => (
        <i key={i}>
          <svg viewBox="0 0 24 24">
            <path d={d} fillRule="evenodd" />
          </svg>
        </i>
      ))}
    </div>
  );
}

// Confetti, once, the first time this browser sees a new shout-out.
export function Cheer({ id }: { id: string }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem('jw_cheer') === id) return;
      localStorage.setItem('jw_cheer', id);
    } catch {
      return;
    }
    setOn(true);
    const timer = setTimeout(() => setOn(false), 3400);
    return () => clearTimeout(timer);
  }, [id]);
  if (!on) return null;
  return (
    <div className="confetti" aria-hidden="true">
      {Array.from({ length: 30 }, (_, i) => (
        <i key={i} className={`k${i % 5}`} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 6) * 0.11}s` }} />
      ))}
    </div>
  );
}
