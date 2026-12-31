import Link from 'next/link';
import { Board } from './board';
import { aiOn } from '../../../lib/site-ai';
import { notFound, redirect } from 'next/navigation';
import { anyUser } from '../../../lib/auth';
import { getState, today as todayIST } from '../../../lib/data';
import { actState, crew, isDate, isOpen, longDate, mastersOf, openSite, runs, type Seat, staffOf, summary } from '../../../lib/sites';
import { logout } from '../../actions';
import { Cancel, Copy, Submit } from '../../client';
import { Notice, type Query } from '../../ui';
import { addMember, addStaff, changeStaff, removeMember, saveDetails, setLead } from '../actions';
import { type Ctx, Empty, Ids, link, Meter, pct, when } from './bits';
import { Fees } from './fees';
import { feesOf, rupees, totals } from '../../../lib/site-fees';
import { Files } from './files';
import { filesOf } from '../../../lib/site-files';
import { Plan } from './plan';
import { Studio } from './studio';
import { designsOf } from '../../../lib/site-studio';
import { StreamTab, Tasks } from './work';
import '../sites.css';

export const metadata = { title: 'Project · jouleWise Tasks' };
const SEAT: Record<Seat, string> = { admin: 'Admin', lead: 'Project lead', member: 'Project team', client: 'Client', none: '' };
const home = (process.env.APP_URL ?? 'https://tasks.joulewise.tech').replace(/\/$/, '');

function Overview({ c }: { c: Ctx }) {
  const { site, today } = c;
  const sum = summary(site, today);
  const late = sum.lateActs.length + sum.lateTasks.length + sum.missedDates.length;
  const moved = sum.slipped.length + sum.clashes.length;
  const fees = feesOf(site, c.seat), money = fees ? totals(fees, today) : null; // null for everyone but admins
  const feeItems = money ? money.toRaise.length + money.overdue.length : 0;
  return (
    <>
      {site.about && <p className="ps-lede">{site.about}</p>}
      <div className="ps-tiles">
        <div className="glass ps-tile"><b>{sum.percent}%</b><span>of the plan done</span><Meter value={sum.percent} tone="go" /></div>
        <div className="glass ps-tile"><b>{sum.done} of {sum.acts}</b><span>activities done</span></div>
        <Link className="glass ps-tile" href={link(site, { tab: 'tasks' })}><b>{sum.open}</b><span>open {sum.open === 1 ? 'task' : 'tasks'}</span></Link>
        <div className={`glass ps-tile${late ? ' bad' : ''}`}><b>{late}</b><span>late {late === 1 ? 'item' : 'items'}</span></div>
        <Link className="glass ps-tile" href={`${link(site, { tab: 'plan' })}#keys`}><b>{sum.next ? longDate(sum.next.date) : 'None set'}</b><span>{sum.next ? `next key date: ${sum.next.title}` : 'next key date'}</span></Link>
      </div>
      {(late > 0 || sum.unset > 0 || moved > 0 || feeItems > 0) && (
        <section className="glass ps-box">
          <h3>Needs attention</h3>
          <ul className="ps-list">
            {sum.missedDates.map((d) => <li key={d.id}><span className="chip bad">Key date missed</span><b>{d.title}</b><span className="meta">{longDate(d.date)}</span></li>)}
            {sum.lateActs.map((a) => <li key={a.id}><span className="chip bad">Activity late</span><Link href={`${link(site, { tab: 'plan', act: a.id })}#a-${a.id}`}><b>{a.title}</b></Link><span className="meta">was due {longDate(a.end)}, {pct(site, a)}% done{a.ownerId ? `, ${c.name(a.ownerId)}` : ''}</span></li>)}
            {sum.lateTasks.map((t) => <li key={t.id}><span className="chip bad">Task late</span><Link href={link(site, { tab: 'tasks', task: t.id })}><b>{t.title}</b></Link><span className="meta">was due {longDate(t.due)}, {c.name(t.assigneeId)}</span></li>)}
            {sum.slipped.map((a) => <li key={`s${a.id}`}><span className="chip bad">Slipped</span><Link href={`${link(site, { tab: 'plan', act: a.id })}#a-${a.id}`}><b>{a.title}</b></Link><span className="meta">now ends {longDate(a.end)}, baseline {longDate(a.base!.end)}</span></li>)}
            {sum.clashes.map((a) => <li key={`c${a.id}`}><span className="chip warn">Order</span><Link href={`${link(site, { tab: 'plan', act: a.id })}#a-${a.id}`}><b>{a.title}</b></Link><span className="meta">is planned to start before the activity it waits for ends</span></li>)}
            {money && money.toRaise.length > 0 && <li><span className="chip solid">Admins only</span><Link href={link(site, { tab: 'fees' })}><b>{money.toRaise.length} retainer {money.toRaise.length === 1 ? 'invoice is' : 'invoices are'} due to be raised</b></Link></li>}
            {money && money.overdue.length > 0 && <li><span className="chip solid">Admins only</span><Link href={link(site, { tab: 'fees' })}><b>{money.overdue.length} {money.overdue.length === 1 ? 'invoice is' : 'invoices are'} overdue</b></Link><span className="meta">{rupees(money.overdue.reduce((s, i) => s + i.amount + i.gst - i.paid - i.tds, 0))} still due</span></li>}
            {sum.unset > 0 && <li><span className="chip warn">Plan</span><Link href={link(site, { tab: 'plan' })}><b>{sum.unset} {sum.unset === 1 ? 'activity has' : 'activities have'} no dates yet</b></Link><span className="meta">{runs(c.seat) ? 'Set their dates on the Plan tab so they show on the Gantt chart.' : 'The project lead sets these on the Plan tab.'}</span></li>}
          </ul>
        </section>
      )}
      <section className="glass ps-box">
        <h3>Work streams</h3>
        <table className="ps-table">
          <thead><tr><th scope="col">Work stream</th><th scope="col">Activities done</th><th scope="col">Progress</th><th scope="col">Open tasks</th></tr></thead>
          <tbody>
            {site.streams.map((s) => {
              const acts = site.acts.filter((a) => a.streamId === s.id);
              const p = acts.length ? Math.round(acts.reduce((n, a) => n + pct(site, a), 0) / acts.length) : 0;
              return (
                <tr key={s.id}>
                  <th scope="row"><Link href={link(site, { tab: `s-${s.id}` })}>{s.no}. {s.title}</Link></th>
                  <td>{acts.filter((a) => actState(site, a, today) === 'done').length} of {acts.length}</td>
                  <td><Meter value={p} tone="go" /> {p}%</td>
                  <td>{site.tasks.filter((t) => t.streamId === s.id && t.status === 'open').length}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!site.streams.length && <Empty>No work streams yet.</Empty>}
      </section>
      <section className="glass ps-box">
        <h3>Recent changes</h3>
        {site.log.length ? <ul className="ps-log">{site.log.slice(0, 12).map((e) => <li key={e.id}><small>{when(e.at)}</small> <b>{c.name(e.byId)}</b> {e.text}</li>)}</ul> : <Empty>Nothing has changed yet.</Empty>}
      </section>
    </>
  );
}

function People({ c }: { c: Ctx }) {
  const { site, state, seat } = c;
  const lead = state.users.find((u) => u.id === site.leadId);
  const members = c.people.filter((u) => u.id !== site.leadId);
  const outside = state.users.filter((u) => u.active && u.id !== site.leadId && !site.memberIds.includes(u.id)).sort((a, b) => a.name.localeCompare(b.name));
  const staff = staffOf(site, state);
  return (
    <>
      <div className="ps-top"><h2>People</h2></div>
      <p className="meta">Only the people on this page, and admins, can open this project.</p>
      <section className="glass ps-box">
        <div className="ps-top"><h3>Project lead</h3>
          {seat === 'admin' && (
            <details name="ps-add">
              <summary className="btn sm">{lead ? 'Change lead' : 'Choose lead'}</summary>
              <form action={setLead} className="stack"><Ids c={c} />
                <label>Project lead
                  <select name="userId" required defaultValue={site.leadId}><option value="" disabled>Choose a person</option>{state.users.filter((u) => u.active).sort((a, b) => a.name.localeCompare(b.name)).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
                </label>
                <p className="meta">The lead sets the plan, key dates and team. An earlier lead stays on as a member.</p>
                <div className="formacts"><Submit>Save lead</Submit><Cancel /></div>
              </form>
            </details>
          )}
        </div>
        {lead ? <p><b>{lead.name}</b> <span className="meta">{lead.email}</span></p> : <Empty>No lead yet. An admin chooses one.</Empty>}
      </section>
      <section className="glass ps-box">
        <div className="ps-top"><h3>Project team</h3>
          {runs(seat) && outside.length > 0 && (
            <details name="ps-add">
              <summary className="btn sm">Add team member</summary>
              <form action={addMember} className="stack"><Ids c={c} />
                <label>Team member<select name="userId" required defaultValue=""><option value="" disabled>Choose a person</option>{outside.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
                <div className="formacts"><Submit busy="Adding…">Add to project</Submit><Cancel /></div>
              </form>
            </details>
          )}
        </div>
        {members.length ? (
          <ul className="ps-list">
            {members.map((u) => (
              <li key={u.id}><b>{u.name}</b><span className="meta">{u.email}{u.active ? '' : ', deactivated'}</span>
                {runs(seat) && (
                  <span className="acts">
                    <details name={`pm-${u.id}`}>
                      <summary className="btn sm ghost">Remove</summary>
                      <form action={removeMember} className="stack"><Ids c={c} /><input type="hidden" name="userId" value={u.id} />
                        <p className="meta">Remove {u.name} from this project? They will no longer be able to open it.</p>
                        <div className="formacts"><Submit className="btn danger" busy="Removing…">Remove from project</Submit><Cancel /></div>
                      </form>
                    </details>
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : <Empty>No team members yet.</Empty>}
      </section>
      {seat !== 'client' && (
        <section className="glass ps-box">
          <div className="ps-top"><h3>{site.client}&rsquo;s people</h3>
            {seat === 'admin' && (
              <details name="ps-add">
                <summary className="btn sm">Add client person</summary>
                <form action={addStaff} className="grid" autoComplete="off"><Ids c={c} />
                  <label>Name<input name="name" required minLength={2} maxLength={80} /></label>
                  <label>Email<input type="email" name="email" required maxLength={160} /></label>
                  <p className="meta wide">They get a link to choose a password. They can see this project only: its plan, key dates and tasks, and they can comment on tasks.</p>
                  <div className="formacts"><Submit busy="Adding…">Add and send link</Submit><Cancel /></div>
                </form>
              </details>
            )}
          </div>
          {staff.length ? (
            <ul className="ps-list">
              {staff.map((u) => (
                <li key={u.id}><b>{u.name}</b><span className="meta">{u.email}</span>
                  <span className={`chip ${u.active ? (u.pass ? 'good' : 'warn') : 'bad'}`}>{u.active ? (u.pass ? 'Can sign in' : 'Link sent, not used yet') : 'Access removed'}</span>
                  {seat === 'admin' && (
                    <span className="acts">
                      {u.active && u.invite && u.inviteExp > Date.now() && <Copy text={`${home}/invite/${u.invite}`} />}
                      {u.active && <form action={changeStaff}><Ids c={c} /><input type="hidden" name="userId" value={u.id} /><input type="hidden" name="op" value="link" /><Submit className="btn sm" busy="Sending…">Send new link</Submit></form>}
                      {u.active ? (
                        <details name={`pc-${u.id}`}>
                          <summary className="btn sm ghost">Remove access</summary>
                          <form action={changeStaff} className="stack"><Ids c={c} /><input type="hidden" name="userId" value={u.id} /><input type="hidden" name="op" value="off" />
                            <p className="meta">Stop {u.name} from signing in? They are signed out at once.</p>
                            <div className="formacts"><Submit className="btn danger" busy="Removing…">Remove access</Submit><Cancel /></div>
                          </form>
                        </details>
                      ) : <form action={changeStaff}><Ids c={c} /><input type="hidden" name="userId" value={u.id} /><input type="hidden" name="op" value="on" /><Submit className="btn sm" busy="Saving…">Let back in</Submit></form>}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          ) : <Empty>{seat === 'admin' ? 'Nobody from the client yet. Press Add client person to give someone a sign-in.' : 'Nobody from the client yet. An admin can add them.'}</Empty>}
        </section>
      )}
      {runs(seat) && (
        <section className="glass ps-box">
          <div className="ps-top"><h3>Project details</h3>
            <details name="ps-add">
              <summary className="btn sm">Change</summary>
              <form action={saveDetails} className="grid" autoComplete="off"><Ids c={c} />
                <label className="wide">Place<input name="place" maxLength={80} defaultValue={site.place} /></label>
                <label>Starts<input type="date" name="start" required defaultValue={site.start} /></label>
                <label>Ends<input type="date" name="end" defaultValue={site.end} /></label>
                <label className="wide">About the project<textarea name="about" rows={3} maxLength={600} defaultValue={site.about} /></label>
                <div className="formacts"><Submit>Save details</Submit><Cancel /></div>
              </form>
            </details>
          </div>
          <p className="meta">{site.place || 'No place given'}. Starts {longDate(site.start)}{site.end ? `, ends ${longDate(site.end)}` : ', no end date'}.</p>
        </section>
      )}
    </>
  );
}

export default async function ProjectPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Query> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const me = await anyUser();
  if (!me) redirect('/login');
  const state = await getState();
  const found = await openSite(slug, me, state);
  // The same answer for a project that does not exist and one this person is not on, so names are not given away.
  if (!found) notFound();
  const { site, seat } = found;
  const today = todayIST();
  const everyone = [...state.users, ...state.staff];
  const tabRaw = sp.tab ?? '';
  const stream = tabRaw.startsWith('s-') ? site.streams.find((s) => s.id === tabRaw.slice(2)) : undefined;
  const board = isOpen(site); // a team board has master tasks and threads in place of a plan
  const tab = board ? (tabRaw === 'people' ? tabRaw : 'work') : stream ? tabRaw : ['plan', 'tasks', 'files', 'design', 'people'].includes(tabRaw) || (tabRaw === 'fees' && seat === 'admin') ? tabRaw : 'overview';
  const view = sp.view === 'calendar' || sp.view === 'heat' ? sp.view : 'gantt';
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.m ?? '') ? (sp.m as string) : (today < site.start && isDate(site.start) ? site.start : today).slice(0, 7);
  const task = sp.task ?? '';
  const act = sp.act ?? '';
  const here = board && tab === 'work' ? link(site, { task, show: sp.show === 'mine' || sp.show === 'closed' ? sp.show : '' }) : link(site, { tab: tab === 'overview' ? '' : tab, view: tab === 'plan' && view !== 'gantt' ? view : '', m: tab === 'plan' && view === 'calendar' ? sp.m : '', show: tab === 'tasks' ? sp.show : '', gear: tab === 'design' ? sp.gear : '', task: tab === 'tasks' || stream ? task : '' });
  const edit = /^[0-9a-f]{12}:[0-9a-f]{12}$/.test(sp.edit ?? '') ? (sp.edit as string) : ''; // a table row being changed: table:row
  const c: Ctx = { site, seat, me, state, today, here, edit, people: crew(site, state), name: (id) => everyone.find((u) => u.id === id)?.name ?? (id ? 'Someone' : '') };
  const sum = summary(site, today);
  const mine = site.tasks.filter((t) => t.status === 'open' && t.assigneeId === me.id).length;
  const on = (key: string) => (tab === key ? 'page' : undefined);
  return (
    <div className={`ps${seat === 'client' ? ' ps-guest' : ''}`}>
      {seat === 'client' && (
        <div className="ps-bar">
          <span>Signed in as {me.name}</span>
          <form action={logout}><Submit className="btn ghost sm" busy="Signing out…">Sign out</Submit></form>
        </div>
      )}
      <header className="ps-headbar">
        <div>
          <p className="ps-over">{seat === 'client' ? 'Project' : <Link href="/projects">Projects</Link>}{site.place ? ` / ${site.place}` : ''}</p>
          <h1>{site.name}</h1>
        </div>
        {board ? (
          <p className="ps-facts">
            <span><b>{mastersOf(site).filter((t) => t.status === 'open').length}</b> open master {mastersOf(site).filter((t) => t.status === 'open').length === 1 ? 'task' : 'tasks'}</span>
            <span><b>{c.people.length}</b> {c.people.length === 1 ? 'person' : 'people'}</span>
            <span className="chip">{SEAT[seat]}</span>
          </p>
        ) : (
          <p className="ps-facts">
            <span>Lead: <b>{c.name(site.leadId) || 'not chosen yet'}</b></span>
            <span>{longDate(site.start)}{site.end ? ` to ${longDate(site.end)}` : ' onwards'}</span>
            <span><Meter value={sum.percent} tone="go" /> {sum.percent}% done</span>
            <span className="chip">{SEAT[seat]}</span>
          </p>
        )}
      </header>
      <Notice sp={sp} />
      {board ? (
        <nav className="ps-menu" aria-label="Project sections">
          <div className="ps-tabs">
            <Link href={link(site)} aria-current={on('work')}>Work <span>{mastersOf(site).filter((t) => t.status === 'open').length}</span></Link>
            <Link href={link(site, { tab: 'people' })} aria-current={on('people')}>People</Link>
            {mine > 0 && <Link className="ps-mine" href={link(site, { show: 'mine' })}>Your open sub-tasks <span>{mine}</span></Link>}
          </div>
        </nav>
      ) : (
      <nav className="ps-menu" aria-label="Project sections">
        <div className="ps-tabs">
          <Link href={link(site)} aria-current={on('overview')}>Overview</Link>
          <Link href={link(site, { tab: 'plan' })} aria-current={on('plan')}>Plan</Link>
          <Link href={link(site, { tab: 'tasks' })} aria-current={on('tasks')}>Tasks <span>{sum.open}</span></Link>
          <Link href={link(site, { tab: 'files' })} aria-current={on('files')}>Files <span>{filesOf(site, seat).length}</span></Link>
          <Link href={link(site, { tab: 'design' })} aria-current={on('design')}>Design studio <span>{designsOf(site, seat).length}</span></Link>
          <Link href={link(site, { tab: 'people' })} aria-current={on('people')}>People</Link>
          {seat === 'admin' && <Link href={link(site, { tab: 'fees' })} aria-current={on('fees')}>Fees</Link>}
          {mine > 0 && <Link className="ps-mine" href={link(site, { tab: 'tasks', show: 'mine' })}>Your open tasks <span>{mine}</span></Link>}
        </div>
        {site.streams.length > 0 && (
          <div className="ps-streams">
            <p>Work streams</p>
            {site.streams.map((s) => <Link key={s.id} href={link(site, { tab: `s-${s.id}` })} aria-current={on(`s-${s.id}`)}><i>{s.no}</i> {s.title}</Link>)}
          </div>
        )}
      </nav>
      )}
      <div className="ps-body">
        <div className="ps-main">
          {tab === 'work' ? <Board c={c} open={task} show={sp.show ?? ''} ai={aiOn()} /> : tab === 'plan' ? <Plan c={c} view={view} month={month} open={act} /> : tab === 'tasks' ? <Tasks c={c} show={sp.show ?? ''} open={task} /> : tab === 'people' ? <People c={c} /> : tab === 'files' ? <Files c={c} /> : tab === 'fees' ? <Fees c={c} /> : tab === 'design' ? <Studio c={c} sp={sp} /> : stream ? <StreamTab c={c} s={stream} open={task} act={act} /> : <Overview c={c} />}
        </div>
      </div>
    </div>
  );
}
