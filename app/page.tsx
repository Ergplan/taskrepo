import Link from 'next/link';
import { cookies } from 'next/headers';
import { after } from 'next/server';
import { fillLogos } from '../lib/logos';
import { requireUser } from '../lib/auth';
import { cheerLines, cheersOf, dayOf, NONE, onTime, shelfOf } from '../lib/board';
import { dueState, getState, type Task } from '../lib/data';
import { clientNames } from '../lib/ops';
import { chatOn, clientKey, history, type Msg } from '../lib/chat';
import { Chat } from './chat';
import { createTask } from './actions';
import { ClientFolders, dayName, DeleteClient, Finishes, FolderSettings, Logo, NewClient, ShoutOuts, TeamHeat } from './board';
import { Cancel, Filters, LinkHint, PeopleProvider, RememberLayout, Submit } from './client';
import { Cheer, Parade } from './fun';
import { Note, TaskCard } from './task';
import { Notice, TaskFields, type Query } from './ui';
import './clients/clients.css';

const rank = { high: 0, normal: 1, low: 2 };

export default async function Home({ searchParams }: { searchParams: Promise<Query> }) {
  const sp = await searchParams;
  const me = await requireUser();
  const state = await getState();
  after(() => fillLogos().catch(() => {}));
  const { users, tasks } = state;
  const nameOf = (id: string) => (id === me.id ? 'you' : users.find((u) => u.id === id)?.name ?? 'someone');
  const view = ['mine', 'given', 'tagged', 'late', 'closed'].includes(sp.view ?? '') ? (sp.view as string) : 'open';
  const saved = (await cookies()).get('jw_layout')?.value;
  const chosen: 'board' | 'list' = sp.layout === 'list' || sp.layout === 'board' ? sp.layout : saved === 'list' ? 'list' : 'board';
  const project = sp.project ?? '';
  const person = sp.person ?? '';
  const q = (sp.q ?? '').trim();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(sp.day ?? '') ? (sp.day as string) : '';
  const whenOk = sp.when === 'ontime' || sp.when === 'late' ? sp.when : '';
  // A link to one task, a view other than All open, or a day on the map always shows the detailed list.
  const layout = sp.task || view !== 'open' || day ? 'list' : chosen;
  const clientList = clientNames(state);
  const projects = [...new Set([...tasks.map((t) => t.project).filter(Boolean), ...state.folders.map((f) => f.name)])].sort();
  const people = users.filter((u) => u.active && u.id !== me.id).map((u) => ({ id: u.id, name: u.name, email: u.email, phone: u.phone ?? '' }));

  const open = tasks.filter((t) => t.status === 'open');
  const mine = open.filter((t) => t.assigneeId === me.id);
  const given = open.filter((t) => t.createdById === me.id);
  const tagged = open.filter((t) => t.tagIds?.includes(me.id));
  const overdue = open.filter((t) => dueState(t.due).late);
  const closed = tasks.filter((t) => t.status === 'closed');
  const late = mine.filter((t) => dueState(t.due).late).length;
  const closedWeek = closed.filter((t) => t.closedAt > Date.now() - 7 * 864e5).length;
  const shelf = shelfOf(state);
  const folder = shelf.find((f) => f.key === project) ?? shelf[0];
  const named = !!folder.key && folder.key !== NONE;
  const meta = state.folders.find((f) => f.name === folder.key);
  const inFolder = (t: Task) => !project || (project === NONE ? !t.project : t.project === project);
  const festive = new Set(shelf.filter((f) => f.party).map((f) => f.key));
  const cheers = cheersOf(tasks);
  const lines = [
    ...(closedWeek ? [`${closedWeek} ${closedWeek === 1 ? 'task' : 'tasks'} crossed the finish line this week.`] : []),
    ...(cheers.board[0] ? [`${users.find((u) => u.id === cheers.board[0][0])?.name ?? 'Someone'} leads the star board with ${cheers.board[0][1]} stars.`] : []),
    ...cheerLines,
  ];
  const todayLong = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());

  const nowDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  // A link from a message, an email or WhatsApp opens one task on its own.
  const one = sp.task ? tasks.find((t) => t.id === sp.task) : undefined;
  const needle = q.toLowerCase();
  const order = (t: Task) =>
    [festive.has(t.project) ? 0 : 1, t.assigneeId === me.id ? 0 : 1, dueState(t.due).late ? 0 : 1, rank[t.priority], t.due || '9999', t.createdAt].join('|');
  // "Mine" is grouped by when each task is due.
  const groups = ['Overdue', 'Due today', 'Due tomorrow', 'This week', 'Later', 'No due date'];
  const bucket = (t: Task) => {
    if (!t.due) return 5;
    const days = Math.round((Date.parse(t.due) - Date.parse(nowDay)) / 864e5);
    return days < 0 ? 0 : days === 0 ? 1 : days === 1 ? 2 : days <= 7 ? 3 : 4;
  };
  const sorter = (a: Task, b: Task) => (order(a) < order(b) ? -1 : 1);
  const matches = (t: Task) =>
    inFolder(t) && (!person || t.assigneeId === person) && (!needle || `${t.title} ${t.details} ${t.project}`.toLowerCase().includes(needle));
  const pool = view === 'closed' ? closed : view === 'mine' ? mine : view === 'given' ? given : view === 'tagged' ? tagged : view === 'late' ? overdue : open;
  const found = one
    ? [one]
    : pool
        .filter(matches)
        .filter((t) => view !== 'closed' || ((!day || dayOf(t.closedAt) === day) && (!whenOk || (whenOk === 'ontime') === onTime(t))))
        .sort(view === 'closed' ? (a, b) => b.closedAt - a.closedAt : view === 'mine' ? (a, b) => bucket(a) - bucket(b) || sorter(a, b) : sorter);
  // The list draws 60 tasks at a time (each carries its forms), with a button for 60 more.
  const PAGE = 60;
  const limit = Math.min(600, Math.max(PAGE, Math.round(Number(sp.show) / PAGE) * PAGE || PAGE));
  const shown = found.slice(0, limit);

  const link = (target: string, extra: Record<string, string> = {}) => {
    const qs = new URLSearchParams(
      Object.entries({ view: target === 'open' ? '' : target, project, person, q, ...extra }).filter(([, value]) => value),
    ).toString();
    return qs ? `/?${qs}` : '/';
  };
  const keepFilters: Record<string, string> = { ...(view === 'closed' ? { day, when: whenOk } : {}), ...(limit > PAGE ? { show: String(limit) } : {}) };
  const back = one ? `/?task=${one.id}` : link(view, keepFilters);

  // The board: each client's logo with its sticky notes under it; what finished in the last two weeks sits folded below.
  const boardPool = tasks.filter(matches);
  const recent = Date.now() - 14 * 864e5;
  const clients = shelf
    .filter((f) => f.key && (!project || f.key === project))
    .map((f) => {
      const own = boardPool.filter((t) => (f.key === NONE ? !t.project : t.project === f.key));
      return {
        folder: f,
        open: own.filter((t) => t.status === 'open').sort((x, y) => Number(!!y.startedAt) - Number(!!x.startedAt) || sorter(x, y)),
        done: own.filter((t) => t.status === 'closed' && t.closedAt > recent).sort((x, y) => y.closedAt - x.closedAt),
      };
    })
    .filter((c) => c.open.length || c.done.length || project);
  // Inside one client the board has three lanes: to do, in progress, and finished in the last two weeks.
  const own = boardPool.filter(inFolder);
  const lanes: [string, Task[], string][] = [
    ['To do', own.filter((t) => t.status === 'open' && !t.startedAt).sort(sorter), 'Nothing waiting. Assign a task above.'],
    ['In progress', own.filter((t) => t.status === 'open' && t.startedAt).sort(sorter), 'Press Start on a note when work begins.'],
    ['Done, last 14 days', own.filter((t) => t.status === 'closed' && t.closedAt > recent).sort((x, y) => y.closedAt - x.closedAt), 'Nothing finished in the last two weeks.'],
  ];
  // Picked from the Team list in the left menu: the heading names the person.
  const personName = person ? users.find((u) => u.id === person)?.name ?? '' : '';
  const viewNames: Record<string, string> = { open: 'All open tasks', mine: 'Mine', given: 'Assigned by me', tagged: 'Tagged me', late: 'Overdue', closed: 'Closed' };
  const canSetFolder = named && (me.role === 'admin' || meta?.byId === me.id);
  const exportHref = `/api/export${project || person || q ? `?${new URLSearchParams(Object.entries({ project, person, q }).filter(([, v]) => v)).toString()}` : ''}`;

  // Inside a client, its chat channel sits beside the on-time card.
  let talk: Msg[] | null = null;
  if (chatOn && named && !one) {
    try {
      talk = await history(state, clientKey(folder.name), { limit: 60 });
    } catch (e) {
      console.error('chat: folder channel not loaded', e);
    }
  }
  const hasCheers = cheers.loud.length > 0 || cheers.board.length > 0;
  const sentence = `${me.name.split(' ')[0]}, ${mine.length === 0 ? 'nothing is open on your plate.' : `you have ${mine.length} open ${mine.length === 1 ? 'task' : 'tasks'}${late ? `, ${late} overdue` : ''}.`}`;
  const home = !one && view === 'open' && !project && !day;
  const inClient = !one && !!project;

  return (
    <>
      <section className="top">
        {inClient && named && <Logo folder={folder} />}
        <div className="toptext">
          {inClient ? <h1>{folder.name}</h1> : <h1>{sentence}</h1>}
          <p className="sub">
            {inClient ? `${folder.open} open${folder.late ? `, ${folder.late} late` : ''}. ${sentence}` : `As of ${todayLong}`}
          </p>
          {!inClient && <Parade lines={lines} />}
        </div>
      </section>
      <div className="tiles">
        <Link className="stat" href="/?view=mine" scroll={false}>
          <b>On your plate</b>
          <small>{late ? `${late} overdue` : 'Nothing overdue'}</small>
          <strong className={late ? 'bad' : ''}>{mine.length}</strong>
        </Link>
        <Link className="stat" href="/?view=late" scroll={false}>
          <b>Overdue, whole team</b>
          <small>Past their due date</small>
          <strong className={overdue.length ? 'bad' : ''}>{overdue.length}</strong>
        </Link>
        <Link className="stat" href="/?view=closed" scroll={false}>
          <b>Closed, last 7 days</b>
          <small>Each with an update</small>
          <strong>{closedWeek}</strong>
        </Link>
      </div>
      <Notice sp={sp} />
      {cheers.loud[0] && <Cheer id={`${cheers.loud[0].id}-${cheers.loud[0].at}`} />}

      {home && (
        <section className="clients" aria-label="Clients">
          <h2>Clients</h2>
          <ClientFolders shelf={shelf} />
        </section>
      )}

      <div className="toolbar">
        <details key={tasks.length}>
          <summary className="btn primary">Assign a task{named ? ` in ${folder.name}` : ''}</summary>
          <form action={createTask} className="grid" autoComplete="off">
            <input type="hidden" name="back" value={back} />
            <TaskFields users={users} meId={me.id} project={named ? folder.name : ''} clients={clientList} />
            <div className="formacts">
              <Submit busy="Assigning…">Assign task</Submit>
              <Cancel />
            </div>
          </form>
        </details>
        <NewClient back={back} clients={clientList} />
        {!one && (view === 'open' || inClient) && !day && (
          <nav className="seg layout" aria-label="Show tasks as">
            <Link href={link(view, { layout: 'board' })} scroll={false} aria-current={layout === 'board' ? 'page' : undefined}>Board</Link>
            <Link href={link(view, { layout: 'list' })} scroll={false} aria-current={layout === 'list' ? 'page' : undefined}>List</Link>
          </nav>
        )}
        <a className="btn ghost sm" href={exportHref} download>Download CSV</a>
      </div>

      {one ? (
        <p className="glass onetask">
          Showing one task. <Link href="/">Show all tasks</Link>
        </p>
      ) : (
        <>
          {canSetFolder && (
            <div className="clientacts">
              <FolderSettings folder={folder} back={back} admin={me.role === 'admin'} clients={clientList} />
              <DeleteClient folder={folder} count={tasks.filter((t) => t.project === folder.key).length} clients={clientList} admin={me.role === 'admin'} back={back} />
            </div>
          )}
          <div className="bar" id="tasks">
            <h2 className="viewname">{personName && (home || view === 'open') ? `${personName}’s open tasks` : inClient ? (view === 'open' ? 'Tasks' : viewNames[view]) : home ? 'All open tasks' : viewNames[view]}</h2>
            <Filters view={view} project={project} person={person} q={q} projects={projects} people={users.map((u) => ({ id: u.id, name: u.name }))} />
          </div>
          {view === 'closed' && (day || whenOk) && (
            <p className="picked-filter">
              Showing tasks {whenOk === 'ontime' ? 'finished on time' : whenOk === 'late' ? 'finished late' : 'finished'}
              {day ? ` on ${dayName(day)}` : ''}. <Link href={link('closed')} scroll={false}>Show all closed tasks</Link>
            </p>
          )}
        </>
      )}

      {layout === 'board' && inClient ? (
        <div className="lanes" data-client={project}>
          {lanes.map(([label, list, empty]) => (
            <section key={label} className="lane-col" aria-label={label}>
              <h2>{label} <span>{list.length}</span></h2>
              {list.length === 0 ? (
                <p className="meta">{empty}</p>
              ) : (
                <ul>
                  {list.slice(0, 60).map((t, i) => (
                    <Note key={t.id} t={t} me={me} back={back} party={festive.has(t.project)} nameOf={nameOf} tilt={i % 3} hideClient />
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      ) : layout === 'board' ? (
        <div className="wall">
          {clients.length === 0 && <p className="glass empty">No tasks match. Assign one above.</p>}
          {clients.map(({ folder: f, open: notes, done }) => (
            <section key={f.key} data-client={f.key} className={`client-col${f.party ? ' party' : ''}`} aria-label={f.name}>
              <header>
                <Logo folder={f} />
                <Link href={`/?project=${encodeURIComponent(f.key)}`} scroll={false} className="client-name">{f.name}</Link>
                <span className="counts">{notes.length} open{f.late ? `, ${f.late} late` : ''}</span>
              </header>
              {notes.length === 0 ? (
                <p className="meta">Nothing open here.</p>
              ) : (
                <ul>
                  {notes.slice(0, 40).map((t, i) => (
                    <Note key={t.id} t={t} me={me} back={back} party={festive.has(t.project)} nameOf={nameOf} tilt={i % 3} hideClient />
                  ))}
                </ul>
              )}
              {done.length > 0 && (
                <details className="done-fold">
                  <summary>Done in the last 14 days ({done.length})</summary>
                  <ul>
                    {done.slice(0, 20).map((t, i) => (
                      <Note key={t.id} t={t} me={me} back={back} party={festive.has(t.project)} nameOf={nameOf} tilt={i % 3} hideClient />
                    ))}
                  </ul>
                </details>
              )}
            </section>
          ))}
        </div>
      ) : shown.length === 0 ? (
        <p className="glass empty">
          {!tasks.length
            ? 'No tasks yet. Assign the first one above.'
            : named && !tasks.some(inFolder)
              ? `No tasks in ${folder.name} yet. Use Assign a task above to add the first.`
              : 'Nothing here with these filters.'}
        </p>
      ) : (
        <PeopleProvider people={people}>
          <ul className="glass list">
            {shown.map((t, i) => {
              const head = view === 'mine' && !one && (i === 0 || bucket(shown[i - 1]) !== bucket(t)) ? groups[bucket(t)] : '';
              const helper = t.assigneeId === me.id ? t.createdById : t.assigneeId;
              return [
                head && <li key={`h-${head}`} className="group-head"><h2>{head}</h2></li>,
                <TaskCard
                  key={t.id}
                  t={t}
                  me={me}
                  users={users}
                  back={back}
                  party={festive.has(t.project)}
                  clients={clientList}
                  canAsk={people.length > 0}
                  helper={people.some((p) => p.id === helper) ? helper : ''}
                  nameOf={nameOf}
                  edit={!!one && sp.edit === '1'}
                />,
              ];
            })}
          </ul>
        </PeopleProvider>
      )}
      {layout === 'list' && found.length > shown.length && (
        <p className="more">
          <span className="meta">Showing {shown.length} of {found.length}.</span>{' '}
          <Link className="btn sm" href={link(view, { ...keepFilters, show: String(limit + PAGE) })} scroll={false}>Show {Math.min(PAGE, found.length - shown.length)} more</Link>
        </p>
      )}
      {/* Team stats sit under the tasks, so your work is the first thing on the page. */}
      {!one && (
        <div className={talk || hasCheers ? 'duo stats' : 'stats solo'}>
          <Finishes name={folder.name} tasks={tasks.filter(inFolder)} href={(target, extra) => link(target, extra ?? {})} day={day} />
          {talk ? (
            <section className="glass folderchat" aria-label={`${folder.name} chat`}>
              <Chat
                single
                meId={me.id}
                rooms={[{ key: clientKey(folder.name), kind: 'client', name: folder.name }]}
                start={clientKey(folder.name)}
                first={talk}
                over={{}}
                people={Object.fromEntries(users.map((u) => [u.id, u.name]))}
                tasks={Object.fromEntries(tasks.filter(inFolder).map((t) => [t.id, t.title]))}
              />
            </section>
          ) : (
            <ShoutOuts cheers={cheers} nameOf={(id) => users.find((u) => u.id === id)?.name ?? 'Someone'} />
          )}
        </div>
      )}
      {!one && me.role === 'admin' && (
        <TeamHeat name={folder.name} tasks={tasks.filter(inFolder)} users={users} href={(target, extra) => link(target, extra ?? {})} />
      )}
      {!sp.task && view === 'open' && !day && <RememberLayout layout={layout} />}
    </>
  );
}
