import Link from 'next/link';
import { getState } from '../../lib/data';
import { redirect } from 'next/navigation';
import { addDays, cut, detail, dueLabel, hxMeOrNull, keyDate, peopleOf, pretty, progress, snapshot, STATUS, today, when, WITH, allFiles, type HxTask, type Me, type Person, type Snap, type Status } from '../../lib/hx';
import { aiOn } from '../../lib/hx-agent';
import { logout } from '../actions';
import { Cancel, Copy, Submit } from '../client';
import { site } from '../../lib/hx';
import { Notice, PasswordFields, type Query } from '../ui';
import * as act from './actions';
import { Agent, PanelWait, Uploader } from './hx';
import { anyUser } from '../../lib/auth';
import { NoAccess } from './noaccess';

export const metadata = { title: 'Haldiram · jouleWise', robots: { index: false, follow: false } };

const TABS = [
  ['plants', 'By plant'],
  ['cats', 'By category'],
  ['dates', 'By date'],
  ['ask', 'Ask'],
  ['files', 'Files'],
  ['people', 'People'],
] as const;
type Tab = (typeof TABS)[number][0] | 'me';
const FILTERS = ['q', 'status', 'with', 'owner'] as const;
const KEEP = [...FILTERS, 'g'] as const;

export default async function Haldiram({ searchParams }: { searchParams: Promise<Query> }) {
  const sp = await searchParams;
  // Speed: the sign-in check, the task list and the open task's details are fetched at the same time, not one after
  // another, so opening a task costs one trip to the database. Nothing is shown until the sign-in check has passed.
  const taskId = /^[a-z0-9]{6,40}$/i.test(sp.task ?? '') ? (sp.task as string) : '';
  const snapP = snapshot();
  const infoP = taskId ? detail(taskId) : null;
  snapP.catch(() => {});
  infoP?.catch(() => {});
  const me0 = await hxMeOrNull();
  if (!me0) {
    // Signed in but not let in: say so, and who can open the door. Signed out: Haldiram's own sign-in window,
    // keeping the task an email link pointed at.
    const other = await anyUser();
    if (other?.site) redirect('/projects'); // a client's person on a project site: back to their own project
    if (other) return <NoAccess />;
    redirect(`/haldiram/login${taskId ? `?task=${taskId}` : ''}`);
  }
  const me = me0;
  const state = await getState();
  const people = peopleOf(state);
  const snap = await snapP;
  const tab: Tab = (TABS.some(([k]) => k === sp.tab) || sp.tab === 'me' ? sp.tab : 'plants') as Tab;
  // The links keep the tab and filters; `task` opens one task beside the list.
  const keep: Record<string, string> = Object.fromEntries([['tab', tab === 'plants' ? '' : tab], ...KEEP.map((k) => [k, sp[k] ?? ''])].filter(([, v]) => v));
  const href = (extra: Record<string, string>) => {
    const q = new URLSearchParams(Object.entries({ ...keep, ...extra }).filter(([, v]) => v) as string[][]).toString();
    return q ? `/haldiram?${q}` : '/haldiram';
  };
  const back = href(sp.task ? { task: sp.task } : {});
  const filtered = cut(snap, { text: sp.q, status: sp.status, with: sp.with, owner: sp.owner }, people);
  const day = today();
  const open = snap.tasks.filter((t) => t.status !== 'done');
  const late = open.filter((t) => { const d = keyDate(t); return d && d < day; });
  const week = open.filter((t) => { const d = keyDate(t); return d && d >= day && d <= addDays(day, 7); });
  const selected = sp.task ? snap.tasks.find((t) => t.id === sp.task) : undefined;
  // Names also of people no longer on the page (they may have left a comment or owned a task before).
  const name = (id: string) => people.find((p) => p.id === id)?.name ?? [...state.users, ...state.guests].find((u) => u.id === id)?.name ?? (id ? 'Someone' : '');
  const exportQ = new URLSearchParams(Object.entries({ q: sp.q ?? '', status: sp.status ?? '', with: sp.with ?? '', owner: sp.owner ?? '' }).filter(([, v]) => v)).toString();
  const titles: Record<Tab, string> = { plants: 'Tasks by plant', cats: 'Tasks by category', dates: 'Key dates', ask: 'Ask about the tasks', files: 'Files', people: 'People', me: 'Your account' };
  const showList = tab === 'plants' || tab === 'cats' || tab === 'dates';

  return (
    <div className="hx">
      <aside className="hxrail">
        <Link href="/haldiram" className="hxbrand">
          <b>jouleWise</b> <i>×</i> <b>Haldiram</b>
          <small>Energy projects tracker</small>
        </Link>
        <nav aria-label="Views">
          {TABS.map(([k, label]) => (
            <Link key={k} href={href({ tab: k === 'plants' ? '' : k, task: '', g: '' })} aria-current={tab === k ? 'page' : undefined}>
              <Icon name={k} />
              {label}
              {k === 'plants' && <em>{snap.plants.length}</em>}
              {k === 'cats' && <em>{snap.cats.length}</em>}
              {k === 'dates' && late.length > 0 && <em className="hot">{late.length} late</em>}
            </Link>
          ))}
        </nav>
        <div className="hxme">
          <Link href={me.side === 'Haldiram' ? href({ tab: 'me', task: '' }) : '/account'}>
            <b>{me.user.name}</b>
            <small>{me.side}{me.superAdmin ? ', super admin' : me.admin ? ', admin' : ''}</small>
          </Link>
          {me.side === 'jouleWise' && <Link className="btn ghost sm" href="/">Back to jouleWise Tasks</Link>}
          <form action={logout}>
            <input type="hidden" name="to" value="haldiram" />
            <Submit className="btn ghost sm" busy="Signing out…">Sign out</Submit>
          </form>
        </div>
      </aside>

      <main className="hxmain">
        <header className="hxhead">
          <div>
            <h1>{titles[tab]}</h1>
            <p className="hxstats">
              <Link href={href({ status: 'open', task: '' })}><b>{open.length}</b> open</Link>
              <Link href={href({ tab: 'dates', task: '' })} className={late.length ? 'late' : ''}><b>{late.length}</b> late</Link>
              <Link href={href({ tab: 'dates', task: '' })}><b>{week.length}</b> due in 7 days</Link>
              <Link href={href({ status: 'Done', task: '' })}><b>{snap.tasks.length - open.length}</b> done</Link>
            </p>
          </div>
          <div className="hxtools">
            {showList && (
              <details className="hxnew">
                <summary className="btn accent">New task</summary>
                <form action={act.addTask} className="hxform" autoComplete="off">
                  <input type="hidden" name="back" value={back} />
                  <TaskFields snap={snap} people={people} />
                  <label className="wide">
                    Milestones, one per line. Add a date after a bar: Site survey | 2027-01-15
                    <textarea name="milestones" rows={3} placeholder={'Data from plant | 2027-01-10\nProposal to Haldiram | 2027-01-20\nDecision by MD Sir'} />
                  </label>
                  <div className="formacts">
                    <Submit busy="Adding…">Add task</Submit>
                    <Cancel />
                  </div>
                </form>
              </details>
            )}
            <details className="hxexport">
              <summary className="btn">Export</summary>
              <div className="menu">
                <p>{showList ? `The ${filtered.length} tasks in view` : 'All tasks'}</p>
                <a download href={`/api/haldiram/export?format=xlsx&${showList ? exportQ : ''}`}>Excel (.xlsx)</a>
                <a download href={`/api/haldiram/export?format=csv&${showList ? exportQ : ''}`}>CSV</a>
                <a download href={`/api/haldiram/export?format=json&${showList ? exportQ : ''}`}>JSON</a>
                <a target="_blank" rel="noopener" href={`/api/haldiram/export?format=pdf&${showList ? exportQ : ''}`}>PDF (print page)</a>
              </div>
            </details>
          </div>
        </header>
        <Notice sp={sp} />

        {showList && (
          <form className="hxfilters" method="get" action="/haldiram">
            {tab !== 'plants' && <input type="hidden" name="tab" value={tab} />}
            {sp.g && tab !== 'dates' && <input type="hidden" name="g" value={sp.g} />}
            <label className="grow">
              Search
              <input type="search" name="q" defaultValue={sp.q} placeholder="Task, note, milestone" />
            </label>
            <label>
              Status
              <select name="status" defaultValue={sp.status ?? ''}>
                <option value="">Any</option>
                <option value="open">Not done</option>
                {(Object.keys(STATUS) as Status[]).map((s) => <option key={s} value={STATUS[s]}>{STATUS[s]}</option>)}
              </select>
            </label>
            <label>
              With
              <select name="with" defaultValue={sp.with ?? ''}>
                <option value="">Anyone</option>
                {WITH.map((w) => <option key={w}>{w}</option>)}
              </select>
            </label>
            <label>
              Owner
              <select name="owner" defaultValue={sp.owner ?? ''}>
                <option value="">Anyone</option>
                {people.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <button className="btn">Show</button>
            {FILTERS.some((k) => sp[k]) && <Link className="btn ghost" href={href({ q: '', status: '', with: '', owner: '' })}>Clear</Link>}
          </form>
        )}

        <div className={selected ? 'hxsplit open' : 'hxsplit'}>
          <section className="hxbody" aria-label={titles[tab]}>
            {tab === 'plants' && <Groups snap={snap} tasks={filtered} by="plant" me={me} back={back} href={href} name={name} pick={sp.g} />}
            {tab === 'cats' && <Groups snap={snap} tasks={filtered} by="cat" me={me} back={back} href={href} name={name} pick={sp.g} />}
            {tab === 'dates' && <Dates snap={snap} tasks={filtered} href={href} />}
            {tab === 'ask' && <Agent ai={aiOn()} plants={snap.plants.map((p) => p.name)} />}
            {tab === 'files' && <Files snap={snap} href={href} name={name} />}
            {tab === 'people' && <People me={me} people={people} back={back} snap={snap} />}
            {tab === 'me' && <Account me={me} back={back} />}
          </section>
          <PanelWait />
          {selected && infoP && <TaskPanel t={selected} info={await infoP} snap={snap} people={people} me={me} back={back} close={href({ task: '' })} name={name} />}
        </div>
      </main>
    </div>
  );
}

function Icon({ name }: { name: string }) {
  const d: Record<string, string> = {
    plants: 'M3 21V9l6 4V9l6 4V5h6v16zM7 17h2M12 17h2M17 17h2',
    cats: 'M4 5h7v7H4zM13 5h7v7h-7zM4 14h7v6H4zM13 14h7v6h-7z',
    dates: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5',
    ask: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
    files: 'M6 3h8l4 4v14H6zM14 3v4h4',
    people: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M17 11a3 3 0 1 0 0-6M19 15c2 1 3 3 3 6',
  };
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d[name] ?? ''} /></svg>;
}

function TaskFields({ snap, people, t }: { snap: Snap; people: Person[]; t?: HxTask }) {
  return (
    <>
      <label className="wide">
        Task
        <input name="title" required minLength={3} maxLength={200} defaultValue={t?.title} placeholder="Heat pump sizing for B-1" />
      </label>
      <label>
        Plant
        <select name="plant" required defaultValue={t?.plantId ?? ''}>
          <option value="" disabled>Choose</option>
          {snap.plants.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <label>
        Category
        <select name="cat" required defaultValue={t?.catId ?? ''}>
          <option value="" disabled>Choose</option>
          {snap.cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      <label>
        Status
        <select name="status" defaultValue={t?.status ?? 'open'}>
          {(Object.keys(STATUS) as Status[]).map((s) => <option key={s} value={s}>{STATUS[s]}</option>)}
        </select>
      </label>
      <label>
        With
        <select name="with" defaultValue={t?.with ?? 'Both'}>
          {WITH.map((w) => <option key={w}>{w}</option>)}
        </select>
      </label>
      <label>
        Owner
        <select name="owner" defaultValue={t?.ownerId ?? ''}>
          <option value="">No owner yet</option>
          {people.filter((p) => p.active || p.id === t?.ownerId).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.side})</option>)}
        </select>
      </label>
      <label>
        Due date
        <input type="date" name="due" defaultValue={t?.due} />
      </label>
      <label className="wide">
        Current status
        <textarea name="note" rows={2} defaultValue={t?.note} placeholder="Where it stands now" />
      </label>
      <label className="wide">
        Next step
        <textarea name="next" rows={2} defaultValue={t?.next} placeholder="What happens next, and who does it" />
      </label>
      <label className="wide">
        Remarks
        <textarea name="remarks" rows={2} maxLength={4000} defaultValue={t?.remarks} />
      </label>
    </>
  );
}

// A task as one line: title, where it is, the next milestone and the date that matters now.
function Row({ t, snap, href, show, name }: { t: HxTask; snap: Snap; href: (e: Record<string, string>) => string; show: 'plant' | 'cat' | 'both'; name: (id: string) => string }) {
  const p = progress(t);
  const kd = keyDate(t);
  const due = dueLabel(kd);
  const plant = snap.plants.find((x) => x.id === t.plantId)?.name;
  const cat = snap.cats.find((x) => x.id === t.catId)?.name;
  return (
    <li className={`hxrow s-${t.status}`}>
      <Link href={href({ task: t.id })} scroll={false} data-task={t.id} data-title={t.title}>
        <span className="t">
          <b>{t.title}</b>
          <small>
            {show !== 'cat' && plant}
            {show === 'both' && ' · '}
            {show !== 'plant' && cat}
            {t.ownerId && ` · ${name(t.ownerId)}`}
          </small>
        </span>
        <span className="m">
          {p.next ? <>Next: {p.next.title.length > 70 ? `${p.next.title.slice(0, 69)}…` : p.next.title}</> : t.status === 'done' ? 'Finished' : 'No milestones yet'}
          <MiniTrack share={p.share} total={p.total} done={p.done} finished={t.status === 'done'} />
        </span>
        <span className="pills">
          <span className={`pill st-${t.status}`}>{STATUS[t.status]}</span>
          <span className={`pill w-${t.with.toLowerCase()}`}>{t.with === 'Both' ? 'Both sides' : `With ${t.with}`}</span>
        </span>
        <span className={`due ${due.tone}`}>{t.status === 'done' ? `Done ${t.doneAt ? when(t.doneAt).split(',')[0] : ''}` : due.text}</span>
      </Link>
    </li>
  );
}
// The small road on every task line: milestones as dots along the way, the bike where the task is now,
// and a chequered flag at the finish.
function MiniTrack({ share, total, done, finished }: { share: number; total: number; done: number; finished?: boolean }) {
  const at = Math.round(share * 100);
  return (
    <span className={`ride${finished ? ' won' : ''}`} role="img" aria-label={finished ? 'Finished' : total ? `${done} of ${total} milestones done` : 'Not started on the road yet'}>
      <span className="lane" aria-hidden="true">
        <i className="gone" style={{ width: `${at}%` }} />
        {Array.from({ length: Math.min(total, 12) }, (_, i) => <i key={i} className={i < done ? 'stop on' : 'stop'} style={{ left: `${((i + 1) / (total + 1)) * 100}%` }} />)}
        <svg className="bk" viewBox="0 0 46 34" style={{ left: `${at}%` }}>
          <g fill="none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="9" cy="26" r="7" className="w" />
            <circle cx="37" cy="26" r="7" className="w" />
            <path d="M9 26l8-12h12l8 12M17 14l6 12 6-12M16 10h4M29 14l-1.5-5h4" className="fr" />
            <path d="M20 11l5-6 5 4" className="w" />
          </g>
          <circle cx="27" cy="3" r="3.2" className="hd" />
        </svg>
        <i className="finish" />
      </span>
      <i className="cflag" aria-hidden="true" />
    </span>
  );
}

// Plants (or categories) as folder tabs across the top; only the chosen folder's tasks show below, so nothing needs scrolling past.
function Groups({ snap, tasks, by, me, back, href, name, pick }: { snap: Snap; tasks: HxTask[]; by: 'plant' | 'cat'; me: Me; back: string; href: (e: Record<string, string>) => string; name: (id: string) => string; pick?: string }) {
  const groups = by === 'plant' ? snap.plants : snap.cats;
  const day = today();
  const of = (t: HxTask) => (by === 'plant' ? t.plantId : t.catId);
  const stats = (id: string) => {
    const all = snap.tasks.filter((t) => of(t) === id);
    const open = all.filter((t) => t.status !== 'done');
    return { all: all.length, open: open.length, late: open.filter((t) => keyDate(t) && keyDate(t) < day).length };
  };
  // Opens on the chosen folder, else the first one with tasks in view, else "All".
  const g = pick === 'all' ? null : groups.find((x) => x.id === pick) ?? (pick ? null : groups.find((x) => tasks.some((t) => of(t) === x.id)) ?? null);
  const shown = g ? tasks.filter((t) => of(t) === g.id) : tasks;
  const st = g ? stats(g.id) : null;
  const loc = g && 'location' in g ? (g as { location: string }).location : '';
  const what = by === 'plant' ? 'plant' : 'category';
  return (
    <>
      <nav className="ftabs" aria-label={by === 'plant' ? 'Plants' : 'Categories'}>
        <Link href={href({ g: 'all', task: '' })} scroll={false} className="ftab" aria-current={!g ? 'page' : undefined}>
          <b>All</b><small>{tasks.length}</small>
        </Link>
        {groups.map((x) => {
          const n = stats(x.id);
          const inView = tasks.filter((t) => of(t) === x.id).length;
          return (
            <Link key={x.id} href={href({ g: x.id, task: '' })} scroll={false} className={`ftab${inView ? '' : ' none'}`} aria-current={g?.id === x.id ? 'page' : undefined}>
              <b>{x.name}{n.late > 0 && <i className="lateN" title={`${n.late} late`}>{n.late} late</i>}</b>
              <small>{n.open} open</small>
            </Link>
          );
        })}
      </nav>
      <section className="fbody">
        <header>
          <div>
            <h2>{g ? g.name : `All ${by === 'plant' ? 'plants' : 'categories'}`}</h2>
            <p>
              {g && st
                ? <>{loc && `${loc} · `}{st.open} open{st.late > 0 && <>, <span className="late">{st.late} late</span></>}{st.all - st.open > 0 ? `, ${st.all - st.open} done` : ''}</>
                : `${shown.length} tasks in view`}
            </p>
          </div>
          {g && st && <span className="ring" style={{ '--p': st.all ? (st.all - st.open) / st.all : 0 } as React.CSSProperties} role="img" aria-label={`${Math.round(st.all ? ((st.all - st.open) / st.all) * 100 : 0)}% done`}><b>{Math.round(st.all ? ((st.all - st.open) / st.all) * 100 : 0)}%</b></span>}
          {me.admin && g && (
            <details className="gedit">
              <summary className="btn ghost sm">Edit {what}</summary>
              <form action={by === 'plant' ? act.editPlant : act.editCat} className="stack">
                <input type="hidden" name="back" value={back} />
                <input type="hidden" name="id" value={g.id} />
                <label>Name<input name="name" required minLength={2} maxLength={60} defaultValue={g.name} /></label>
                {by === 'plant' && <label>Location<input name="location" maxLength={120} defaultValue={loc} /></label>}
                <div className="formacts"><Submit>Save</Submit><Cancel /></div>
              </form>
              {st && st.all === 0 && (
                <form action={by === 'plant' ? act.deletePlant : act.deleteCat} className="stack confirm">
                  <input type="hidden" name="back" value={href({ g: '', task: '' })} />
                  <input type="hidden" name="id" value={g.id} />
                  <p>Delete {g.name}? It has no tasks.</p>
                  <div className="formacts"><Submit className="btn danger sm" busy="Deleting…">Delete {what}</Submit><Cancel small /></div>
                </form>
              )}
            </details>
          )}
          {me.admin && (
            <details className="gedit">
              <summary className="btn ghost sm">+ Add {what}</summary>
              <form action={by === 'plant' ? act.addPlant : act.addCat} className="stack">
                <input type="hidden" name="back" value={back} />
                <label>Name<input name="name" required minLength={2} maxLength={60} placeholder={by === 'plant' ? 'A-20' : 'Water'} /></label>
                {by === 'plant' && <label>Location<input name="location" maxLength={120} placeholder="Sector 63, Noida" /></label>}
                <div className="formacts"><Submit busy="Adding…">Add {what}</Submit><Cancel /></div>
              </form>
            </details>
          )}
        </header>
        {shown.length ? (
          <ul className="hxrows">{shown.map((t) => <Row key={t.id} t={t} snap={snap} href={href} show={g ? (by === 'plant' ? 'cat' : 'plant') : 'both'} name={name} />)}</ul>
        ) : (
          <p className="empty">{st && st.all ? 'No tasks here match the filters.' : 'No tasks yet. Add one with New task.'}</p>
        )}
      </section>
    </>
  );
}

// Every open task's dates in one timeline: milestones and due dates, grouped into late, this week, next week and later.
function Dates({ snap, tasks, href }: { snap: Snap; tasks: HxTask[]; href: (e: Record<string, string>) => string }) {
  const day = today();
  type Item = { date: string; kind: 'Milestone' | 'Due date'; title: string; t: HxTask };
  const items: Item[] = [];
  const undated: HxTask[] = [];
  for (const t of tasks.filter((x) => x.status !== 'done')) {
    const ms = t.ms.filter((m) => !m.doneAt && m.due);
    for (const m of ms) items.push({ date: m.due, kind: 'Milestone', title: m.title, t });
    if (t.due && !ms.some((m) => m.due === t.due)) items.push({ date: t.due, kind: 'Due date', title: 'Task due', t });
    if (!ms.length && !t.due) undated.push(t);
  }
  items.sort((a, b) => a.date.localeCompare(b.date));
  const buckets: [string, string, Item[]][] = [
    ['late', 'Late', items.filter((i) => i.date < day)],
    ['week', 'This week', items.filter((i) => i.date >= day && i.date <= addDays(day, 7))],
    ['next', 'Next week', items.filter((i) => i.date > addDays(day, 7) && i.date <= addDays(day, 14))],
    ['later', 'Later', items.filter((i) => i.date > addDays(day, 14))],
  ];
  const plant = (t: HxTask) => snap.plants.find((p) => p.id === t.plantId)?.name;
  return (
    <div className="hxdates">
      {buckets.map(([k, label, list]) => (
        <section key={k} className={`bucket b-${k}`}>
          <h2>{label} <small>{list.length} {list.length === 1 ? 'date' : 'dates'}</small></h2>
          {list.length === 0 ? <p className="empty">Nothing {k === 'late' ? 'late. Good.' : 'here.'}</p> : (
            <ol>
              {[...new Set(list.map((i) => i.date))].map((d) => (
                <li key={d}>
                  <time dateTime={d}><b>{pretty(d).split(' ').slice(0, 2).join(' ')}</b><small>{dueLabel(d).text.split(', ')[1] ?? new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`))}</small></time>
                  <ul>
                    {list.filter((i) => i.date === d).map((i, n) => (
                      <li key={n}>
                        <Link href={href({ task: i.t.id })} scroll={false} data-task={i.t.id} data-title={i.t.title}>
                          <span className={`kind ${i.kind === 'Milestone' ? 'ms' : 'due'}`}>{i.kind}</span>
                          <b>{i.t.title} <span className="where">{plant(i.t)}</span></b>
                          <small>{i.kind === 'Milestone' ? `${i.title} · ` : ''}{snap.cats.find((c) => c.id === i.t.catId)?.name} · with {i.t.with}</small>
                          <MiniTrack share={progress(i.t).share} total={progress(i.t).total} done={progress(i.t).done} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          )}
        </section>
      ))}
      <section className="bucket b-none">
        <h2>No date yet <small>{undated.length}</small></h2>
        {undated.length ? (
          <ul className="plain">
            {undated.map((t) => <li key={t.id}><Link href={href({ task: t.id })} scroll={false} data-task={t.id} data-title={t.title}><b>{t.title}</b> <small>{plant(t)}</small></Link></li>)}
          </ul>
        ) : <p className="empty">Every open task has a date.</p>}
      </section>
    </div>
  );
}

// The road to the finish flag: milestones are the stops, the bike is where the task is now.
function Track({ t }: { t: HxTask }) {
  const p = progress(t);
  const W = 460, x0 = 40, x1 = W - 40;
  const y = (x: number) => 96 - 16 * Math.sin(((x - x0) / (x1 - x0)) * Math.PI);
  const at = x0 + (x1 - x0) * p.share;
  const stops = t.ms.map((m, i) => ({ m, x: x0 + ((x1 - x0) * (i + 1)) / (t.ms.length + 1) }));
  const road = `M${x0} 96 Q ${W / 2} ${96 - 32} ${x1} 96`;
  return (
    <figure className="hxtrack">
      <svg viewBox={`0 0 ${W} 132`} role="img" aria-label={`${p.done} of ${p.total} milestones done${t.status === 'done' ? ', finished' : ''}`}>
        <path d={road} className="road" />
        <path d={road} className="lane" />
        <defs>
          <pattern id="hxchk" width="10" height="10" patternUnits="userSpaceOnUse">
            <rect width="10" height="10" fill="#fff" />
            <rect width="5" height="5" className="sq" />
            <rect x="5" y="5" width="5" height="5" className="sq" />
          </pattern>
        </defs>
        <g className="flag" transform={`translate(${x1 + 2} 30)`}>
          <line x1="0" y1="0" x2="0" y2="68" />
          <path d="M0 1 h30 v20 h-30z" fill="url(#hxchk)" />
        </g>
        {stops.map(({ m, x }, i) => (
          <g key={m.id} className={m.doneAt ? 'stop done' : 'stop'} transform={`translate(${x} ${y(x)})`}>
            <circle r="8" />
            <text y="4" textAnchor="middle">{m.doneAt ? '✓' : i + 1}</text>
            <title>{`${i + 1}. ${m.title}${m.due ? `, ${pretty(m.due)}` : ''}${m.doneAt ? ', done' : ''}`}</title>
          </g>
        ))}
        <g className="bike" transform={`translate(${at - 30} ${y(at) - 44}) scale(1.3)`}>
          <g fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="9" cy="26" r="7.5" className="wheel" />
            <circle cx="37" cy="26" r="7.5" className="wheel" />
            <path d="M9 26l8-12h12l8 12M17 14l6 12 6-12M16 10h4M29 14l-1.5-5h4" />
            <path d="M20 11l5-6 5 4" className="rider" />
          </g>
          <circle cx="27" cy="3" r="3" className="head" />
        </g>
      </svg>
      <figcaption>{t.status === 'done' ? 'Finished.' : p.total ? `${p.done} of ${p.total} milestones done.${p.next ? ` Next: ${p.next.title}${p.next.due ? `, ${dueLabel(p.next.due).text}` : ''}.` : ''}` : 'No milestones yet. Add the stops on the way below.'}</figcaption>
    </figure>
  );
}

function TaskPanel({ t, info, snap, people, me, back, close, name }: { t: HxTask; info: Awaited<ReturnType<typeof detail>>; snap: Snap; people: Person[]; me: Me; back: string; close: string; name: (id: string) => string }) {
  const { comments, files, log } = info;
  const plant = snap.plants.find((p) => p.id === t.plantId);
  const cat = snap.cats.find((c) => c.id === t.catId);
  const ids = (
    <>
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="id" value={t.id} />
    </>
  );
  const following = t.watchers.includes(me.user.id);
  return (
    <aside className="hxpanel" aria-label={`Task: ${t.title}`} id="task">
      <header>
        <p className="crumbs">{plant?.name} · {cat?.name}</p>
        <h2>{t.title}</h2>
        <Link href={close} className="btn ghost sm close" scroll={false} aria-label="Close the task">Close</Link>
      </header>
      <div className="statusbar" role="group" aria-label="Status">
        {(Object.keys(STATUS) as Status[]).map((s) => (
          <form key={s} action={act.setStatus}>
            {ids}
            <input type="hidden" name="status" value={s} />
            <button className={`seg st-${s}`} aria-pressed={t.status === s} disabled={t.status === s}>{STATUS[s]}</button>
          </form>
        ))}
      </div>
      <Track t={t} />
      <dl className="facts">
        <div><dt>With</dt><dd>{t.with === 'Both' ? 'Both sides' : t.with}</dd></div>
        <div><dt>Owner</dt><dd>{t.ownerId ? name(t.ownerId) : 'No owner yet'}</dd></div>
        <div><dt>Due</dt><dd className={dueLabel(t.due).tone}>{t.due ? dueLabel(t.due).text : 'No date'}</dd></div>
        <div><dt>Updated</dt><dd>{when(t.updated)}</dd></div>
      </dl>
      {t.note && <div className="block"><h3>Current status</h3><p>{t.note}</p></div>}
      {t.next && <div className="block"><h3>Next step</h3><p>{t.next}</p></div>}
      {t.remarks && <div className="block"><h3>Remarks</h3><p>{t.remarks}</p></div>}
      <div className="acts">
        <details>
          <summary className="btn sm">Edit task</summary>
          <form action={act.editTask} className="hxform" autoComplete="off">
            {ids}
            <TaskFields snap={snap} people={people} t={t} />
            <div className="formacts"><Submit>Save changes</Submit><Cancel /></div>
          </form>
        </details>
        <form action={act.follow}>
          {ids}
          <Submit className="btn ghost sm" busy="Saving…">{following ? 'Stop following' : 'Follow: email me changes'}</Submit>
        </form>
        {me.admin && (
          <details>
            <summary className="btn ghost sm danger-text">Delete task</summary>
            <form action={act.deleteTask} className="stack confirm">
              {ids}
              <p>Delete “{t.title}” for everyone? Its milestones, comments and files go with it and cannot be brought back.</p>
              <div className="formacts"><Submit className="btn danger" busy="Deleting…">Delete task</Submit><Cancel /></div>
            </form>
          </details>
        )}
      </div>

      <section className="sect">
        <h3>Milestones <small>{t.ms.filter((m) => m.doneAt).length} of {t.ms.length} done</small></h3>
        <ol className="mslist">
          {t.ms.map((m, i) => (
            <li key={m.id} className={m.doneAt ? 'done' : ''}>
              <form action={act.toggleMilestone}>
                {ids}
                <input type="hidden" name="ms" value={m.id} />
                <button className="tick" aria-pressed={!!m.doneAt} aria-label={`${m.doneAt ? 'Mark not done' : 'Mark done'}: ${m.title}`}>{m.doneAt ? '✓' : i + 1}</button>
              </form>
              <div className="what">
                <span>{m.title}</span>
                <small className={m.doneAt ? '' : dueLabel(m.due).tone}>{m.doneAt ? `Done ${when(m.doneAt)}${m.doneBy ? ` by ${name(m.doneBy)}` : ''}` : m.due ? dueLabel(m.due).text : 'No date'}</small>
              </div>
              <details>
                <summary className="btn ghost sm">Edit</summary>
                <form action={act.editMilestone} className="stack">
                  {ids}
                  <input type="hidden" name="ms" value={m.id} />
                  <label>Milestone<input name="title" required minLength={2} maxLength={200} defaultValue={m.title} /></label>
                  <label>Date<input type="date" name="due" defaultValue={m.due} /></label>
                  <div className="formacts"><Submit>Save</Submit><Cancel small /></div>
                </form>
                <form action={act.deleteMilestone} className="stack confirm">
                  {ids}
                  <input type="hidden" name="ms" value={m.id} />
                  <p>Delete this milestone?</p>
                  <div className="formacts"><Submit className="btn danger sm" busy="Deleting…">Delete milestone</Submit><Cancel small /></div>
                </form>
              </details>
            </li>
          ))}
        </ol>
        <details>
          <summary className="btn sm">+ Add a milestone</summary>
          <form action={act.addMilestone} className="inline">
            {ids}
            <input name="title" required minLength={2} maxLength={200} placeholder="What will be reached" aria-label="Milestone" />
            <input type="date" name="due" aria-label="Date" />
            <Submit className="btn accent sm" busy="Adding…">Add</Submit>
            <Cancel small />
          </form>
        </details>
      </section>

      <section className="sect">
        <h3>Files <small>{files.length}</small></h3>
        {files.length > 0 && (
          <ul className="filelist">
            {files.map((f) => (
              <li key={f.id}>
                <a href={`/api/haldiram/files/${f.id}`} target="_blank" rel="noopener">{f.name}</a>
                <small>{Math.max(1, Math.round(f.size / 1024))} KB · {name(f.byId)} · {when(f.at)}</small>
                {(f.byId === me.user.id || me.admin) && (
                  <details>
                    <summary className="btn ghost sm">Delete</summary>
                    <form action={act.deleteFile} className="stack confirm">
                      {ids}
                      <input type="hidden" name="file" value={f.id} />
                      <p>Delete {f.name}?</p>
                      <div className="formacts"><Submit className="btn danger sm" busy="Deleting…">Delete file</Submit><Cancel small /></div>
                    </form>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
        <Uploader taskId={t.id} />
      </section>

      <section className="sect">
        <h3>Comments <small>{comments.length}</small></h3>
        <ul className="comments">
          {comments.map((c) => {
            const who = people.find((p) => p.id === c.byId);
            return (
              <li key={c.id} className={who?.side === 'Haldiram' ? 'hr' : 'jw'}>
                <p className="by"><b>{who?.name ?? 'Someone'}</b> <span className="side">{who?.side}</span> <small>{when(c.at)}</small></p>
                <p className="body">{c.body}</p>
                {(c.byId === me.user.id || me.admin) && (
                  <details>
                    <summary className="btn ghost sm">Delete</summary>
                    <form action={act.deleteComment} className="stack confirm">
                      {ids}
                      <input type="hidden" name="comment" value={c.id} />
                      <p>Delete this comment?</p>
                      <div className="formacts"><Submit className="btn danger sm" busy="Deleting…">Delete comment</Submit><Cancel small /></div>
                    </form>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
        <form action={act.addComment} className="stack">
          {ids}
          <label>
            Add a comment. The owner, followers and everyone in the thread get an email.
            <textarea name="body" rows={3} required minLength={2} maxLength={4000} placeholder="An update, a question or a decision" />
          </label>
          <div className="formacts"><Submit busy="Posting…">Post comment</Submit><Cancel /></div>
        </form>
      </section>

      <section className="sect">
        <h3>History</h3>
        <ul className="history">
          {log.map((l, i) => <li key={i}><b>{l.byId ? name(l.byId) : 'Import'}</b> {l.what} <small>{when(l.at)}</small></li>)}
        </ul>
      </section>
    </aside>
  );
}

async function Files({ snap, href, name }: { snap: Snap; href: (e: Record<string, string>) => string; name: (id: string) => string }) {
  const files = await allFiles();
  if (!files.length) return <p className="empty">No files yet. Open a task and upload them there, so each file sits with its task.</p>;
  return (
    <table className="hxtable">
      <thead><tr><th>File</th><th>Task</th><th>Plant</th><th>By</th><th>When</th></tr></thead>
      <tbody>
        {files.map((f) => {
          const t = snap.tasks.find((x) => x.id === f.taskId);
          return (
            <tr key={f.id}>
              <td><a href={`/api/haldiram/files/${f.id}`} target="_blank" rel="noopener">{f.name}</a></td>
              <td>{t ? <Link href={href({ task: t.id })}>{t.title}</Link> : 'Deleted task'}</td>
              <td>{t ? snap.plants.find((p) => p.id === t.plantId)?.name : ''}</td>
              <td>{name(f.byId)}</td>
              <td>{when(f.at)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function People({ me, people, back, snap }: { me: Me; people: Person[]; back: string; snap: Snap }) {
  const owned = (id: string) => snap.tasks.filter((t) => t.ownerId === id && t.status !== 'done').length;
  const hr = people.filter((p) => p.side === 'Haldiram');
  const jw = people.filter((p) => p.side === 'jouleWise' && p.active);
  return (
    <div className="hxpeople">
      <section>
        <h2>Haldiram</h2>
        {hr.length === 0 && <p className="empty">No one from Haldiram yet.{me.admin ? ' Add the first person below.' : ''}</p>}
        <ul className="plist">
          {hr.map((p) => (
            <li key={p.id} className={p.active ? '' : 'off'}>
              <span><b>{p.name}</b><small>{p.email}{p.admin ? ' · admin' : ''}{!p.active ? ' · deactivated' : !p.user.pass ? ' · has not signed in yet' : ''}</small></span>
              <em>{owned(p.id)} open</em>
              {me.admin && p.active && p.user.invite && p.user.inviteExp > Date.now() && (
                <div className="invite">
                  <label>
                    Sign-in link, works once until {pretty(new Date(p.user.inviteExp + 5.5 * 36e5).toISOString().slice(0, 10))}
                    <input readOnly value={`${site}/invite/${p.user.invite}`} />
                  </label>
                  <Copy text={`${site}/invite/${p.user.invite}`} />
                </div>
              )}
              {me.admin && p.id !== me.user.id && (
                <div className="acts">
                  {p.active && <GuestOp p={p} op={p.admin ? 'member' : 'admin'} label={p.admin ? 'Make member' : 'Make admin'} back={back} />}
                  {p.active && <GuestOp p={p} op="link" label={p.user.pass ? 'Send password reset link' : 'Send sign-in link again'} back={back} />}
                  {!p.active && <GuestOp p={p} op="activate" label="Reactivate" back={back} />}
                  {p.active && (
                    <details>
                      <summary className="btn ghost sm danger-text">Deactivate</summary>
                      <form action={act.changeGuest} className="stack confirm">
                        <input type="hidden" name="back" value={back} />
                        <input type="hidden" name="id" value={p.id} />
                        <input type="hidden" name="op" value="deactivate" />
                        <p>Deactivate {p.name}? They are signed out at once and can no longer sign in. Their comments and tasks stay.</p>
                        <div className="formacts"><Submit className="btn danger sm" busy="Deactivating…">Deactivate</Submit><Cancel small /></div>
                      </form>
                    </details>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
        {me.admin && (
          <details className="hxadd">
            <summary className="btn accent">+ Add someone from Haldiram</summary>
            <form action={act.addGuest} className="hxform">
              <input type="hidden" name="back" value={back} />
              <label>Name<input name="name" required minLength={2} maxLength={80} /></label>
              <label>Work email<input type="email" name="email" required /></label>
              <label>
                Access
                <select name="role" defaultValue="member">
                  <option value="member">Member: works on tasks</option>
                  <option value="admin">Admin: also adds plants, categories and people</option>
                </select>
              </label>
              <p className="hint wide">They get an email with a link to choose a password. They see only this page, never jouleWise’s other work.</p>
              <div className="formacts"><Submit busy="Adding…">Add person</Submit><Cancel /></div>
            </form>
          </details>
        )}
      </section>
      <section>
        <h2>jouleWise</h2>
        <ul className="plist">
          {jw.map((p) => (
            <li key={p.id}>
              <span><b>{p.name}</b><small>{p.email}{p.user.role === 'admin' ? ' · super admin' : p.admin ? ' · admin' : ''}</small></span>
              <em>{owned(p.id)} open</em>
              {me.superAdmin && p.user.role !== 'admin' && (
                <form action={act.setTeamRole}>
                  <input type="hidden" name="back" value={back} />
                  <input type="hidden" name="id" value={p.id} />
                  <input type="hidden" name="role" value={p.admin ? 'member' : 'admin'} />
                  <Submit className="btn ghost sm">{p.admin ? 'Make member here' : 'Make admin here'}</Submit>
                </form>
              )}
            </li>
          ))}
        </ul>
        <p className="hint">Only the jouleWise people listed here can open this page. {me.superAdmin ? <>Choose who else on the team can, on <Link href="/access">Client page access</Link>.</> : 'An admin of jouleWise Tasks chooses who else on the team can.'} Super admins choose which of them are admins here.</p>
      </section>
    </div>
  );
}
function GuestOp({ p, op, label, back }: { p: Person; op: string; label: string; back: string }) {
  return (
    <form action={act.changeGuest}>
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="id" value={p.id} />
      <input type="hidden" name="op" value={op} />
      <Submit className="btn ghost sm">{label}</Submit>
    </form>
  );
}

function Account({ me, back }: { me: Me; back: string }) {
  if (me.side !== 'Haldiram') return <p>Your password and emails are on your <Link href="/account">Account page</Link>.</p>;
  return (
    <div className="hxaccount">
      <section>
        <h2>Emails</h2>
        <p>{me.user.mail === false ? 'Off. You get no emails from this page.' : `On. ${me.user.email} gets an email when a task you own, follow or commented on changes, a morning summary, and reminders when your items are due.`}</p>
        <form action={act.guestMail2}>
          <input type="hidden" name="back" value={back} />
          <input type="hidden" name="mail" value={me.user.mail === false ? 'on' : 'off'} />
          <Submit className="btn">{me.user.mail === false ? 'Turn emails on' : 'Turn emails off'}</Submit>
        </form>
      </section>
      <section>
        <h2>Change your password</h2>
        <form action={act.guestPassword} className="stack">
          <input type="hidden" name="back" value={back} />
          <label>Current password<input type="password" name="current" required autoComplete="current-password" /></label>
          <PasswordFields />
          <div className="formacts"><Submit>Change password</Submit><Cancel /></div>
        </form>
      </section>
    </div>
  );
}
