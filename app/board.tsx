import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import { closuresOf, heatOf, teamHeatOf, type cheersOf, type Shelf, trackOf } from '../lib/board';
import { shortDate, type Task } from '../lib/data';
import { Cancel, Submit } from './client';
import { createFolder, deleteClient, rateTask, saveFolder, shoutTask } from './more';
import { NewName } from './pick';

const swatches = ['Blue', 'Orange', 'Green', 'Violet', 'Pink', 'Teal'];

// A folder's symbol: its uploaded logo, or its initials on the folder's colour.
export function Logo({ folder }: { folder: Shelf }) {
  if (folder.logo && folder.id) return <img className="logo" src={`/api/logo/${folder.id}?v=${folder.logo}`} alt="" width={36} height={36} />;
  const initials = !folder.key ? 'All' : folder.party ? '★' : folder.name.split(/\s+/).map((word) => word[0]).slice(0, 2).join('').toUpperCase();
  return <span className={`logo c${folder.color}`} aria-hidden="true">{initials}</span>;
}

export function ShelfTabs({ shelf, current, href }: { shelf: Shelf[]; current?: string; href: (key: string) => string }) {
  return (
    <nav className="shelf" aria-label="Folders">
      {shelf.map((folder) => (
        <Link key={folder.key || 'all'} href={href(folder.key)} data-client={folder.key || undefined} className={folder.party ? 'tab party' : 'tab'} aria-current={current !== undefined && folder.key === current ? 'true' : undefined}>
          <Logo folder={folder} />
          <span>
            <b>{folder.name}</b>
            <small>{folder.open} open{folder.late ? `, ${folder.late} late` : ''}</small>
          </span>
        </Link>
      ))}
    </nav>
  );
}

// The clients on the home page: a glass folder each, with its logo, open and late counts, and a bar of how much is done.
export function ClientFolders({ shelf }: { shelf: Shelf[] }) {
  const named = shelf.filter((f) => f.key);
  if (!named.length) return <p className="meta">No clients yet. Add the first with + New client.</p>;
  return (
    <div className="folders">
      {named.map((f) => (
        <Link key={f.key} href={`/?project=${encodeURIComponent(f.key)}`} data-client={f.key} className={`cfolder${f.party ? ' party' : ''}${f.late ? ' haslate' : ''}`}>
          <Logo folder={f} />
          <b>{f.name}</b>
          <small>{f.open ? `${f.open} open` : 'Nothing open'}{f.late ? `, ${f.late} late` : ''}</small>
        </Link>
      ))}
    </div>
  );
}

const dayName = (day: string) => new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
export { dayName };

// The on-time card: the headline share, four numbers that open the matching list, and a day map of finishes.
export function Finishes({ name, tasks, href, day }: { name: string; tasks: Task[]; href: (view: string, extra?: Record<string, string>) => string; day: string }) {
  const n = closuresOf(tasks);
  const heat = heatOf(tasks);
  const facts = [
    { label: 'Finished', value: n.closed, tone: '', to: href('closed') },
    { label: 'Still running', value: n.open, tone: '', to: href('open') },
    { label: 'On time', value: n.good, tone: 'good', to: href('closed', { when: 'ontime' }) },
    { label: 'Overdue now', value: n.late, tone: n.late ? 'bad' : '', to: href('late') },
  ];
  const level = (c: { total: number; good: number; late: number; future: boolean }) =>
    c.future ? 'future' : !c.total ? 'none' : c.late === 0 ? `g${Math.min(3, c.total)}` : c.good === 0 ? 'late' : 'mixed';
  return (
    <section className="glass finishes">
      <header>
        <h2>On-time finishes, {name}</h2>
        <p className="num">
          <strong>{n.share === null ? '–' : `${n.share}%`}</strong>
          <small>{n.closed ? `${n.good} of ${n.closed} finished tasks met their due date` : 'Nothing finished yet'}</small>
        </p>
      </header>
      <nav className="quad" aria-label="Open a list">
        {facts.map((f) => (
          <Link key={f.label} href={`${f.to}#tasks`} className={`fact ${f.tone}`}>
            <b>{f.value}</b>
            <span>{f.label}</span>
          </Link>
        ))}
      </nav>
      <div className="heat">
        <p className="meta">Finishes by day, last 12 weeks. Pick a day to see what was finished.</p>
        <div className="grid12">
          <span className="days" aria-hidden="true"><i>Mon</i><i /><i>Wed</i><i /><i>Fri</i><i /><i>Sun</i></span>
          {heat.cols.map((col, w) => (
            <span key={w} className="week">
              <i className="month">{col.month}</i>
              {col.cells.map((c) => {
                const tip = c.future ? dayName(c.day) : `${dayName(c.day)}: ${c.total ? `${c.total} finished, ${c.good} on time` : 'nothing finished'}`;
                return c.future || !c.total ? (
                  <i key={c.day} className={`cell ${level(c)}`} data-tip={tip} aria-label={tip} role="img" />
                ) : (
                  <Link key={c.day} href={`${href('closed', { day: c.day })}#tasks`} className={`cell ${level(c)}${c.day === day ? ' picked' : ''}`} data-tip={tip} aria-label={tip} />
                );
              })}
            </span>
          ))}
        </div>
        <p className="legend" aria-hidden="true">
          <span><i className="cell g1" /><i className="cell g2" /><i className="cell g3" /> On time</span>
          <span><i className="cell mixed" /> Some late</span>
          <span><i className="cell late" /> Late</span>
          <span><i className="cell none" /> None</span>
        </p>
      </div>
    </section>
  );
}

// The road a task rides on, from the day it was assigned to its due date, with a flag at the finish.
export function Track({ task }: { task: Task }) {
  const k = trackOf(task);
  const steps = task.checklist ?? [];
  const done = steps.filter((x) => x.done).length;
  return (
    <div className={`track ${k.tone}`}>
      <div className="road" aria-hidden="true" style={{ '--at': k.at } as CSSProperties}>
        <i className="rider">
          <svg viewBox="0 0 34 26" width="46" height="35">
            <g fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="7" cy="19" r="5.5" stroke="#17223b" />
              <circle cx="27" cy="19" r="5.5" stroke="#17223b" />
              <path d="M7 19l6-9h9l5 9M13 10l4 9 5-9M12 7.5h3M22 10l-1-3.5h3" stroke="currentColor" />
              <path d="M15 8l4-4.5 3.5 3" stroke="#17223b" />
              <path d="M16.5 10.5l1.5 5" stroke="#17223b" />
            </g>
            <circle cx="20.5" cy="2.6" r="2.4" fill="currentColor" />
          </svg>
        </i>
        <i className="flag" />
      </div>
      <small>{k.text}{steps.length ? `, ${done} of ${steps.length} steps done` : ''}</small>
    </div>
  );
}

export function Stars({ n }: { n: number }) {
  return <span className="stars" role="img" aria-label={`${n} out of 5 stars`}>{'★'.repeat(n)}{'☆'.repeat(5 - n)}</span>;
}

export function ShoutOuts({ cheers, nameOf }: { cheers: ReturnType<typeof cheersOf>; nameOf: (id: string) => string }) {
  if (!cheers.loud.length && !cheers.board.length) return null;
  return (
    <section className="glass shout">
      <h2>
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 10v4h3l7 5V5L6 10zm13.5 2a4 4 0 0 0-2-3.5v7a4 4 0 0 0 2-3.5zM15 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z" /></svg>
        Shout-outs
      </h2>
      {cheers.loud.length === 0 && <p className="meta">No shout-outs yet. An admin can give one on any finished task.</p>}
      <ul>
        {cheers.loud.map((cheer) => (
          <li key={cheer.id}>
            {cheer.stars > 0 && <Stars n={cheer.stars} />} <b>{nameOf(cheer.toId)}</b> for <Link href={`/?task=${cheer.id}`}>{cheer.title}</Link>
            <q>{cheer.note}</q>
            <small>From {nameOf(cheer.byId)}, {shortDate(cheer.at)}</small>
          </li>
        ))}
      </ul>
      <ol className="podium" aria-label="Most stars in the last 30 days">
        {cheers.board.map(([id, stars]) => (
          <li key={id}>
            <b>{nameOf(id)}</b>
            <span>{stars} {stars === 1 ? 'star' : 'stars'} in 30 days</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function RateForm({ ids, now }: { ids: ReactNode; now?: { stars: number; note: string } | null }) {
  return (
    <form action={rateTask} className="stack">
      {ids}
      <fieldset className="rate">
        <legend>How well was this done?</legend>
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n}>
            <input type="radio" name="stars" value={n} required defaultChecked={now?.stars === n} />
            {n} {n === 1 ? 'star' : 'stars'}
          </label>
        ))}
      </fieldset>
      <label>
        Comment, shown on the task
        <input name="note" maxLength={200} defaultValue={now?.note} placeholder="What went well, or what to do better" />
      </label>
      <div className="formacts">
        <Submit>Save rating</Submit>
        <Cancel />
      </div>
    </form>
  );
}

export function ShoutForm({ ids, now }: { ids: ReactNode; now?: { note: string } | null }) {
  return (
    <form action={shoutTask} className="stack">
      {ids}
      <label>
        Shout-out, shown to the whole team{now ? '. Clear the line to take it back' : ''}
        <input name="note" maxLength={200} required={!now} defaultValue={now?.note} placeholder="What made this work stand out" />
      </label>
      <div className="formacts">
        <Submit busy="Posting…">Post shout-out</Submit>
        <Cancel />
      </div>
    </form>
  );
}

export function NewClient({ back, clients }: { back: string; clients: string[] }) {
  return (
    <details className="newclient">
      <summary className="btn sm">+ New client</summary>
      <form action={createFolder} className="stack">
        <input type="hidden" name="back" value={back} />
        <label>
          Client name
          <NewName name="name" clients={clients} />
        </label>
        <label>
          Logo, optional: a PNG, JPG or WebP under 300 KB
          <input type="file" name="logo" accept="image/png,image/jpeg,image/webp" />
        </label>
        <fieldset className="rate">
          <legend>Colour when there is no logo</legend>
          {swatches.map((label, i) => (
            <label key={label}>
              <input type="radio" name="color" value={i} defaultChecked={i === 0} />
              <span className={`dot c${i}`} /> {label}
            </label>
          ))}
        </fieldset>
        <div className="formacts">
          <Submit busy="Adding…">Add client</Submit>
          <Cancel />
        </div>
      </form>
    </details>
  );
}

export function FolderSettings({ folder, back, admin, label = 'Edit client', clients = [] }: { folder: Shelf; back: string; admin: boolean; label?: string; clients?: string[] }) {
  return (
    <details className="clientedit">
      <summary className="btn sm">{label}</summary>
      <form action={saveFolder} className="stack">
        <input type="hidden" name="name" value={folder.name} />
        <input type="hidden" name="back" value={back} />
        <label>
          Name
          <NewName name="rename" clients={clients} initial={folder.name} />
        </label>
        <label>
          Logo, a PNG, JPG or WebP under 300 KB
          <input type="file" name="logo" accept="image/png,image/jpeg,image/webp" />
        </label>
        <label className="tick">
          <input type="checkbox" name="make" /> Make a new logo for me
        </label>
        {folder.logo > 0 && (
          <label className="tick">
            <input type="checkbox" name="drop" /> Remove the current logo
          </label>
        )}
        <fieldset className="rate">
          <legend>Colour when there is no logo</legend>
          {swatches.map((label, i) => (
            <label key={label}>
              <input type="radio" name="color" value={i} defaultChecked={folder.color === i} />
              <span className={`dot c${i}`} /> {label}
            </label>
          ))}
        </fieldset>
        {admin && (
          <label className="tick">
            <input type="checkbox" name="party" defaultChecked={folder.party} /> Celebration folder: its tasks are pinned first and marked
          </label>
        )}
        <div className="formacts">
          <Submit>Save client</Submit>
          <Cancel />
        </div>
      </form>
    </details>
  );
}

// Deleting a client: say what happens to its tasks, and tick to confirm. Celebrations is built in and stays.
export function DeleteClient({ folder, count, clients, admin, back }: { folder: Shelf; count: number; clients: string[]; admin: boolean; back: string }) {
  if (folder.party && folder.name === 'Celebrations') return null;
  const others = clients.filter((n) => n !== folder.name);
  return (
    <details className="clientdelete">
      <summary className="btn sm danger">Delete client</summary>
      <form action={deleteClient} className="stack">
        <input type="hidden" name="name" value={folder.name} />
        <input type="hidden" name="back" value={back} />
        <p><b>Delete {folder.name}?</b> {count ? `It has ${count} ${count === 1 ? 'task' : 'tasks'}, open and closed.` : 'It has no tasks.'}</p>
        {count > 0 && (
          <fieldset className="rate">
            <legend>Its tasks</legend>
            <label><input type="radio" name="fate" value="general" defaultChecked /> Move them to General (no client)</label>
            {others.length > 0 && (
              <label className="moveto">
                <input type="radio" name="fate" value="move" /> Move them to
                <select name="moveto" aria-label="Client to move the tasks to" defaultValue="">
                  <option value="" disabled>Choose a client</option>
                  {others.map((n) => <option key={n}>{n}</option>)}
                </select>
              </label>
            )}
            {admin && <label><input type="radio" name="fate" value="delete" /> Delete them too. This cannot be undone.</label>}
          </fieldset>
        )}
        <label className="tick"><input type="checkbox" name="sure" required /> Yes, delete {folder.name}</label>
        <div className="formacts">
          <Submit className="btn danger" busy="Deleting…">Delete client</Submit>
          <Cancel />
        </div>
      </form>
    </details>
  );
}

// Admins: what each person has due over the next two weeks. One row per person; the first cell is what is already
// overdue, then one bar per day, darker the more is due. Hover or focus a cell to see the tasks; click to open the person's tasks.
type Brief = { id: string; title: string; client: string; due: string; late: boolean };
function Callout({ head, list }: { head: string; list: Brief[] }) {
  return (
    <span className="callout" role="tooltip">
      <b>{head}</b>
      {list.length > 0 && (
        <ul>
          {list.slice(0, 6).map((x) => (
            <li key={x.id} className={x.late ? 'late' : 'ok'}>
              <span>{x.title}</span>
              <small>{x.client || 'General'}{x.late ? `, was due ${dayName(x.due)}` : ''}</small>
            </li>
          ))}
          {list.length > 6 && <li className="more">and {list.length - 6} more</li>}
        </ul>
      )}
    </span>
  );
}

export function TeamHeat({ name, tasks, users, href }: { name: string; tasks: Task[]; users: { id: string; name: string; active: boolean }[]; href: (view: string, extra?: Record<string, string>) => string }) {
  const map = teamHeatOf(tasks, users);
  const load = (n: number) => (!n ? 'none' : `l${n >= 4 ? 3 : n >= 2 ? 2 : 1}`);
  return (
    <section className="glass teamheat" aria-labelledby="teamheat-h">
      <header>
        <h2 id="teamheat-h">Due in the next two weeks, {name}</h2>
        <p className="meta">Open tasks by person and due date, with what is already overdue first. Hover a day to see the tasks; click to open that person&apos;s tasks.</p>
      </header>
      {map.rows.length === 0 ? (
        <p className="meta">No one on the team yet.</p>
      ) : (
        <div className="tgrid">
          <div className="trow tmonths" aria-hidden="true">
            <span className="tname" />
            <i className="lateh">Overdue</i>
            {map.heads.map((h, i) => <i key={i} className={`${h.weekend ? 'wk' : ''}${i === 0 ? ' now' : ''}`}><b>{i === 0 ? 'Today' : h.day}</b> {i === 0 ? '' : h.date}</i>)}
          </div>
          {map.rows.map((r) => {
            const first = r.name.split(' ')[0];
            const to = `${href('open', { person: r.id })}#tasks`;
            const lateLabel = `${r.name}: ${r.late.length ? `${r.late.length} overdue` : 'nothing overdue'}`;
            return (
              <div className="trow" key={r.id}>
                <Link className="tname" href={to}>
                  <b>{r.name}{r.active ? '' : ' (left)'}</b>
                  <small>
                    {r.open ? `${r.open} open` : 'Nothing open'}
                    {r.later || r.undated ? `, ${[r.later && `${r.later} later`, r.undated && `${r.undated} no date`].filter(Boolean).join(', ')}` : ''}
                  </small>
                </Link>
                {r.late.length ? (
                  <Link className={`tc start late o${r.late.length >= 3 ? 3 : r.late.length}`} href={`${href('late', { person: r.id })}#tasks`} aria-label={lateLabel}>
                    <em>{r.late.length}</em>
                    <Callout head={`${first}: ${r.late.length} overdue`} list={r.late} />
                  </Link>
                ) : (
                  <span className="tc start late none" role="img" aria-label={lateLabel}>
                    <Callout head={`${first}: nothing overdue`} list={[]} />
                  </span>
                )}
                {r.days.map((d, i) => {
                  const n = d.open.length;
                  const cls = `tc ${load(n)}${i === 0 ? ' today' : ''}${i >= map.days.length - 5 ? ' end' : ''}${i < 3 ? ' start' : ''}`;
                  const when = i === 0 ? 'today' : dayName(d.day);
                  const label = `${r.name}, ${when}: ${n ? `${n} due` : 'nothing due'}`;
                  const callout = <Callout head={`${first}, ${when}: ${n ? `${n} due` : 'nothing due'}`} list={d.open} />;
                  return n ? (
                    <Link key={d.day} className={cls} href={to} aria-label={label}><em>{n}</em>{callout}</Link>
                  ) : (
                    <span key={d.day} className={cls} role="img" aria-label={label}>{callout}</span>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
      <p className="legend" aria-hidden="true">
        <span><i className="cell tl1" /><i className="cell tl2" /><i className="cell tl3" /> Due that day (1, 2 to 3, 4+)</span>
        <span><i className="cell to1" /><i className="cell to2" /><i className="cell to3" /> Overdue (1, 2, 3+)</span>
        <span><i className="cell none" /> Nothing due</span>
      </p>
    </section>
  );
}
