'use client';

import Link, { useLinkStatus } from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { createContext, useContext, useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import { markRead, sendMessage } from './actions';
import { markSeen, moveToClient } from './more';
import './side.css';

// After a button press the page reloads at the top. This puts it back: the task that was pressed sits where it was on
// screen, or, if that task has left the list, the page returns to the same scroll position.
const KEEP = 'jw_keep';
export function KeepPlace({ stamp }: { stamp: number }) {
  // Opening "Assign a task" or "New client" brings the form into view with the cursor in its first box.
  useEffect(() => {
    const opened = (event: Event) => {
      const box = event.target as HTMLElement;
      if (!(box instanceof HTMLDetailsElement) || !box.open || !box.closest('.toolbar')) return;
      const field = box.querySelector<HTMLInputElement>('input[name=title], input[name=name]');
      field?.focus({ preventScroll: true });
      const top = box.getBoundingClientRect().top;
      if (top < 0 || top > innerHeight * 0.6) box.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    };
    document.addEventListener('toggle', opened, true);
    return () => document.removeEventListener('toggle', opened, true);
  }, []);
  // Browsers refill forms by position when a page is shown again (back, forward, restored tab). Every task card carries
  // its own Change details form, so a refilled value can belong to another task, and saving would move the task to the
  // wrong person or client. Each time a page is shown, its forms go back to what the server sent.
  useEffect(() => {
    const fresh = () => document.querySelectorAll('form').forEach((form) => {
      if (form.getAttribute('method')?.toLowerCase() !== 'get' && !form.contains(document.activeElement)) form.reset();
    });
    fresh();
    const shown = (event: PageTransitionEvent) => { if (event.persisted) fresh(); };
    addEventListener('pageshow', shown);
    return () => removeEventListener('pageshow', shown);
  }, []);
  useEffect(() => {
    const remember = (event: Event) => {
      const hit = event.target as HTMLElement;
      // A press on a submit button counts as well as the form's submit event, which React sometimes handles first.
      const form = hit instanceof HTMLFormElement ? hit : (hit.closest?.('button:not([type=button])') as HTMLButtonElement | null)?.form;
      // Forms drawn after a page change carry no method, so only an explicit GET form (a plain search) is skipped.
      if (!form || form.getAttribute('method')?.toLowerCase() === 'get') return;
      const anchor = form.closest('[data-keep]') as HTMLElement | null;
      try {
        sessionStorage.setItem(KEEP, JSON.stringify({ path: location.pathname, y: scrollY, id: anchor?.id ?? '', top: anchor?.getBoundingClientRect().top ?? 0, at: Date.now() }));
      } catch {}
    };
    document.addEventListener('submit', remember, true);
    document.addEventListener('click', remember, true);
    return () => {
      document.removeEventListener('submit', remember, true);
      document.removeEventListener('click', remember, true);
    };
  }, []);
  useEffect(() => {
    let saved: { path: string; y: number; id: string; top: number; at: number } | null = null;
    try {
      saved = JSON.parse(sessionStorage.getItem(KEEP) ?? 'null');
    } catch {}
    if (!saved || Date.now() - saved.at > 20000 || saved.path !== location.pathname) return;
    const target = () => {
      const el = saved!.id ? document.getElementById(saved!.id) : null;
      return Math.max(0, el ? scrollY + el.getBoundingClientRect().top - saved!.top : saved!.y);
    };
    const place = () => scrollTo({ top: target(), behavior: 'instant' as ScrollBehavior });
    // The router may scroll the page itself a moment after the new page shows (it does when the address did not change),
    // so for a short while any jump away from the task is undone, unless the person scrolls on their own.
    let mine = false;
    const own = () => { mine = true; };
    const guard = () => { if (!mine && Math.abs(scrollY - target()) > 8) place(); };
    place();
    addEventListener('scroll', guard, { passive: true });
    for (const e of ['wheel', 'touchstart', 'keydown', 'pointerdown']) addEventListener(e, own, { passive: true });
    // Content above the task can also settle a moment later (a panel growing, a font arriving), so size changes count too.
    const sizes = new ResizeObserver(guard);
    sizes.observe(document.body);
    const frame = requestAnimationFrame(() => requestAnimationFrame(guard));
    const timers = [120, 300, 600, 1000].map((ms) => setTimeout(guard, ms));
    const end = setTimeout(() => {
      sizes.disconnect();
      removeEventListener('scroll', guard);
      try { sessionStorage.removeItem(KEEP); } catch {}
    }, 1400);
    return () => {
      sizes.disconnect();
      cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
      clearTimeout(end);
      removeEventListener('scroll', guard);
      for (const e of ['wheel', 'touchstart', 'keydown', 'pointerdown']) removeEventListener(e, own);
    };
  }, [stamp]);
  return null;
}

// Remembers Board or List on this device for next time.
export function RememberLayout({ layout }: { layout: 'board' | 'list' }) {
  useEffect(() => {
    document.cookie = `jw_layout=${layout}; path=/; max-age=31536000; samesite=lax`;
  }, [layout]);
  return null;
}

// Submit button that shows it is working and cannot be pressed twice.
export function Submit({ children, className = 'btn accent', busy = 'Saving…' }: { children: ReactNode; className?: string; busy?: string }) {
  const { pending } = useFormStatus();
  return (
    <button className={className} disabled={pending} aria-busy={pending}>
      {pending ? busy : children}
    </button>
  );
}

// Small spinner inside a link while the page it points to is loading.
export function LinkHint() {
  const { pending } = useLinkStatus();
  return pending ? <i className="spin" aria-hidden="true" /> : null;
}

const items = [
  { href: '/', label: 'Tasks', d: 'M4 7l2 2 3-4M4 16l2 2 3-4M13 7h7M13 17h7' },
  { href: '/clients', label: 'Clients', d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' },
  { href: '/activity', label: 'Activity', d: 'M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0' },
  { href: '/messages', label: 'Messages', d: 'M4 5h16v11H10l-4.5 4v-4H4z' },
  { href: '/team', label: 'Team', d: 'M12.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0zM2.5 20c0-3.3 2.9-6 6.5-6s6.5 2.7 6.5 6M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.3c2.1.9 3.5 3 3.5 5.7' },
  { href: '/agent', label: 'Ask Claude', d: 'M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z' },
  { href: '/proposals', label: 'Proposals', d: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6' },
  { href: '/help', label: 'Tutorial', d: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM10 8.5v7l6-3.5z' },
];

export type Member = { id: string; name: string; open: number };

export function Nav({ admin, unread, unseen = 0, team = [] }: { admin: boolean; unread: number; unseen?: number; team?: Member[] }) {
  const path = usePathname();
  const sp = useSearchParams();
  // Team opens into the list of people; picking one shows the tasks they have open. It stays open while one is picked.
  const person = path === '/' ? sp.get('person') ?? '' : '';
  const [teamOpen, setTeamOpen] = useState(false);
  useEffect(() => {
    if (person || path === '/team') setTeamOpen(true);
  }, [person, path]);
  // The tab title shows unread messages on the team's pages (the Haldiram pages keep their own title).
  // It is put back whenever something else (such as the page's own title on navigation) changes it.
  useEffect(() => {
    if (path.startsWith('/haldiram')) return;
    const want = unread ? `(${unread}) jouleWise Tasks` : 'jouleWise Tasks';
    const set = () => { if (document.title !== want) document.title = want; };
    set();
    const watch = new MutationObserver(set);
    watch.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => watch.disconnect();
  }, [unread, path]);
  return (
    <nav className="nav" aria-label="Main">
      {items.filter((item) => item.href !== '/team').map((item) => (
        <Link key={item.href} href={item.href} aria-current={path === item.href || (item.href === '/proposals' && path.startsWith('/proposals/')) ? 'page' : undefined}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={item.d} />
          </svg>
          {item.label}
          <LinkHint />
          {item.href === '/messages' && unread > 0 && <b className="badge">{unread}</b>}
          {item.href === '/activity' && unseen > 0 && <b className="badge">{unseen}</b>}
        </Link>
      ))}
      <button type="button" className="navteam" aria-expanded={teamOpen} aria-controls="teamlist" onClick={() => setTeamOpen(!teamOpen)}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={items[4].d} />
        </svg>
        Team
        <svg className="chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
      </button>
      {teamOpen && (
        <div id="teamlist" className="teamlist">
          {admin && (
            <Link href="/team" className="manage" aria-current={path === '/team' ? 'page' : undefined}>
              Manage the team
              <LinkHint />
            </Link>
          )}
          {team.map((m) => (
            <Link key={m.id} href={`/?person=${m.id}`} scroll={false} aria-current={person === m.id ? 'page' : undefined} title={`${m.name}: ${m.open} open ${m.open === 1 ? 'task' : 'tasks'}`}>
              <span className="avatar">{m.name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span>
              <span className="who">{m.name}</span>
              <LinkHint />
              <span className="n">{m.open}</span>
            </Link>
          ))}
        </div>
      )}
    </nav>
  );
}

type Pick = { project: string; person: string; q: string };

// Filters apply as soon as they change; search applies on Enter or when you leave the box.
export function Filters({ view, project, person, q, projects, people }: Pick & { view: string; projects: string[]; people: { id: string; name: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [pick, setPick] = useState<Pick>({ project, person, q });
  useEffect(() => setPick({ project, person, q }), [project, person, q]);
  const show = (next: Pick) => {
    setPick(next);
    const qs = new URLSearchParams(Object.entries({ view: view === 'open' ? '' : view, ...next }).filter(([, value]) => value)).toString();
    start(() => router.push(qs ? `/?${qs}` : '/', { scroll: false }));
  };
  return (
    <form className="filters" aria-busy={pending} onSubmit={(event) => { event.preventDefault(); show(pick); }}>
      <label>
        Search
        <input type="search" value={pick.q} placeholder="Title, details or project" onChange={(event) => setPick({ ...pick, q: event.target.value })} onBlur={() => pick.q !== q && show(pick)} />
      </label>
      <label>
        Project
        <select value={pick.project} onChange={(event) => show({ ...pick, project: event.target.value })}>
          <option value="">All projects</option>
          {projects.map((name) => <option key={name}>{name}</option>)}
        </select>
      </label>
      <label>
        Person
        <select value={pick.person} onChange={(event) => show({ ...pick, person: event.target.value })}>
          <option value="">Everyone</option>
          {people.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </select>
      </label>
      {(pick.project || pick.person || pick.q) && (
        <button type="button" className="btn ghost sm" onClick={() => show({ project: '', person: '', q: '' })}>Clear</button>
      )}
      {pending && <i className="spin" aria-hidden="true" />}
    </form>
  );
}

export function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setDone(true);
    setTimeout(() => setDone(false), 2000);
  };
  return <button type="button" className="btn sm" onClick={copy}>{done ? 'Copied' : 'Copy link'}</button>;
}

// Teammates one can write to. WhatsApp and Gmail open with the message already written; the person presses send there.
export type Person = { id: string; name: string; email: string; phone: string };
const People = createContext<Person[]>([]);
export function PeopleProvider({ people, children }: { people: Person[]; children: ReactNode }) {
  return <People.Provider value={people}>{children}</People.Provider>;
}

function openWhatsApp(person: Person | undefined, message: string) {
  window.open(`https://wa.me/${person?.phone ?? ''}?text=${encodeURIComponent(message)}`, '_blank', 'noopener');
}

function openMail(person: Person | undefined, subject: string, message: string) {
  const to = person?.email ?? '';
  const onPhone = /Android|iPhone|iPad/i.test(navigator.userAgent);
  const url = onPhone
    ? `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`
    : `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(to)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`;
  window.open(url, '_blank', 'noopener');
}

export function Reach({ person }: { person: Person }) {
  return (
    <>
      <button type="button" className="btn sm" onClick={() => openWhatsApp(person, '')}>WhatsApp</button>
      <button type="button" className="btn sm" onClick={() => openMail(person, 'jouleWise Tasks', '')}>Gmail</button>
    </>
  );
}

// Ask a teammate for help on one task: in the app, on WhatsApp or by email.
export function Ask({ taskId, title, due, suggest, back }: { taskId: string; title: string; due: string; suggest: string; back: string }) {
  const people = useContext(People);
  const [toId, setToId] = useState(suggest || people[0]?.id || '');
  const note = useRef<HTMLTextAreaElement>(null);
  const person = people.find((one) => one.id === toId);
  const outside = () =>
    `${note.current?.value.trim() || 'Can you help me with this task?'}\n\nTask: ${title}${due ? ` (${due})` : ''}\n${window.location.origin}/?task=${taskId}`;
  return (
    <form action={sendMessage} className="stack">
      <input type="hidden" name="taskId" value={taskId} />
      <input type="hidden" name="back" value={back} />
      <label>
        Ask
        <select name="toId" value={toId} onChange={(event) => setToId(event.target.value)} required>
          {people.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </select>
      </label>
      <label>
        What you need
        <textarea ref={note} name="text" rows={3} required minLength={2} maxLength={2000} placeholder="Say where you are stuck or what you need from them" />
      </label>
      <div className="acts">
        <Submit busy="Sending…">Send message</Submit>
        <button type="button" className="btn" onClick={() => openWhatsApp(person, outside())}>Open in WhatsApp</button>
        <button type="button" className="btn" onClick={() => openMail(person, `Help needed: ${title}`, outside())}>Open in Gmail</button>
        <Cancel />
      </div>
      {person && !person.phone && <p className="meta">{person.name} has no WhatsApp number saved, so WhatsApp will ask you to pick the contact.</p>}
    </form>
  );
}

// Marks a conversation as read once it is on screen.
export function Seen({ withId, unread }: { withId: string; unread: number }) {
  const router = useRouter();
  useEffect(() => {
    if (unread > 0) markRead(withId).then(() => router.refresh());
  }, [withId, unread, router]);
  return null;
}

// Marks everything in Activity as seen once the page is open, so the badge clears.
export function SeenAll() {
  const router = useRouter();
  useEffect(() => {
    markSeen().then(() => router.refresh());
  }, [router]);
  return null;
}

// Closes the form's fold and clears what was typed.
export function Cancel({ small }: { small?: boolean }) {
  return (
    <button type="button" className={small ? 'btn ghost sm' : 'btn ghost'} onClick={(event) => {
      const box = event.currentTarget.closest('details');
      event.currentTarget.form?.reset();
      if (box) box.open = false;
    }}>Cancel</button>
  );
}

// Admins drag a sticky note onto another client's column to move the task there.
export function DragToClient() {
  const router = useRouter();
  const [said, setSaid] = useState<{ ok: boolean; text: string; at: number } | null>(null);
  useEffect(() => {
    let id = '', from = '';
    // A client column on the board, a client's own lanes, or a client folder in the left menu.
    const column = (event: Event) => (event.target as HTMLElement).closest?.('[data-client]') as HTMLElement | null;
    const clear = () => document.querySelectorAll('.dragging, .drop-here').forEach((el) => el.classList.remove('dragging', 'drop-here'));
    const start = (event: DragEvent) => {
      const note = (event.target as HTMLElement).closest?.('.note[draggable=true]') as HTMLElement | null;
      if (!note) return;
      id = note.dataset.id ?? '';
      from = column(event)?.dataset.client ?? '';
      event.dataTransfer?.setData('text/plain', id);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
      note.classList.add('dragging');
    };
    const over = (event: DragEvent) => {
      const col = column(event);
      if (!id || !col) return;
      event.preventDefault();
      if (!col.classList.contains('drop-here')) {
        document.querySelectorAll('.drop-here').forEach((el) => el.classList.remove('drop-here'));
        if (col.dataset.client !== from) col.classList.add('drop-here');
      }
    };
    const drop = async (event: DragEvent) => {
      const col = column(event);
      if (!id || !col) return;
      event.preventDefault();
      const task = id, to = col.dataset.client ?? '';
      id = '';
      clear();
      if (to === from) return;
      const result = await moveToClient(task, to);
      setSaid({ ...result, at: Date.now() });
      router.refresh();
    };
    const end = () => { id = ''; clear(); };
    document.addEventListener('dragstart', start);
    document.addEventListener('dragover', over);
    document.addEventListener('drop', drop);
    document.addEventListener('dragend', end);
    return () => {
      document.removeEventListener('dragstart', start);
      document.removeEventListener('dragover', over);
      document.removeEventListener('drop', drop);
      document.removeEventListener('dragend', end);
    };
  }, [router]);
  useEffect(() => {
    if (!said) return;
    const timer = setTimeout(() => setSaid(null), 4000);
    return () => clearTimeout(timer);
  }, [said]);
  return said ? <p key={said.at} className={`movetoast${said.ok ? '' : ' bad'}`} role={said.ok ? 'status' : 'alert'}>{said.text}</p> : null;
}

// The task views in the left menu always cover every client, like their counts; inside a client folder none is marked.
const views = [['open', 'All open'], ['mine', 'Mine'], ['given', 'Assigned by me'], ['tagged', 'Tagged me'], ['late', 'Overdue'], ['closed', 'Closed']] as const;
export function Views({ counts }: { counts: Record<string, number> }) {
  const path = usePathname();
  const sp = useSearchParams();
  const here = path === '/' && !sp.get('task') && !sp.get('project');
  const view = here ? sp.get('view') ?? 'open' : '';
  const href = (target: string) => (target === 'open' ? '/' : `/?view=${target}`);
  const count = { open: counts.open, mine: counts.mine, given: counts.given, tagged: counts.tagged ?? 0, late: counts.late, closed: counts.closed };
  return (
    <nav className="seg views" aria-label="Which tasks">
      {views.map(([id, label]) => (
        <Link key={id} href={href(id)} scroll={false} aria-current={id === view ? 'page' : undefined} className={id === 'late' && count.late ? 'hot' : undefined}>
          {label} <span>{count[id]}</span>
          <LinkHint />
        </Link>
      ))}
    </nav>
  );
}

// Marks the client you are in, in the left menu.
export function CurrentClient() {
  const sp = useSearchParams();
  const path = usePathname();
  const project = path === '/' ? sp.get('project') ?? '' : null;
  useEffect(() => {
    document.querySelectorAll('.side .shelf a').forEach((a) => {
      const key = a.getAttribute('data-client') ?? '';
      if (project !== null && key === project) a.setAttribute('aria-current', 'true');
      else a.removeAttribute('aria-current');
    });
  }, [project]);
  return null;
}

// Hides or shows the app's left menu. The choice is kept in a cookie, so the page is drawn the right way the next time
// (the layout reads it on the server). `at` says which of the two buttons this is: the one inside the menu, or the one
// that brings the menu back. The [ key does the same when nobody is typing.
export function SideToggle({ at }: { at: 'menu' | 'page' }) {
  const set = (closed: boolean) => {
    document.querySelector('.shell')?.setAttribute('data-side', closed ? 'closed' : 'open');
    document.cookie = `jw_side=${closed ? 'closed' : 'open'}; path=/; max-age=31536000; samesite=lax`;
  };
  useEffect(() => {
    if (at !== 'menu') return;
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key !== '[' || e.metaKey || e.ctrlKey || e.altKey || (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)))) return;
      set(document.querySelector('.shell')?.getAttribute('data-side') !== 'closed');
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [at]);
  return (
    <button type="button" className={`sidetoggle ${at}`} onClick={() => set(at === 'menu')} title={at === 'menu' ? 'Hide the menu ( [ )' : 'Show the menu ( [ )'} aria-label={at === 'menu' ? 'Hide the menu' : 'Show the menu'}>
      <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><rect x="2.5" y="3.5" width="15" height="13" rx="2.5" /><path d="M7.5 3.5v13" /></svg>
      {at === 'page' && <span>Menu</span>}
    </button>
  );
}
