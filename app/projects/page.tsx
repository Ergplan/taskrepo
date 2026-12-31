import Link from 'next/link';
import { redirect } from 'next/navigation';
import { anyUser } from '../../lib/auth';
import { getState, today as todayIST } from '../../lib/data';
import { allSites, crew, isOpen, longDate, mastersOf, seatOf, summary } from '../../lib/sites';
import { logout } from '../actions';
import { Cancel, Submit } from '../client';
import { Notice, type Query } from '../ui';
import { newProject } from './actions';
import './sites.css';

export const metadata = { title: 'Projects · jouleWise Tasks' };

// Projects: the ones this person is on. Admins see every project and can open a new one.
export default async function Projects({ searchParams }: { searchParams: Promise<Query> }) {
  const sp = await searchParams;
  const me = await anyUser();
  if (!me) redirect('/login');
  const state = await getState();
  const sites = (await allSites(state)).filter((s) => seatOf(s, me, state) !== 'none').sort((a, b) => a.name.localeCompare(b.name));
  const team = state.users.find((u) => u.id === me.id);
  if (!team) {
    // A client's own person has exactly one project; one of Haldiram's people has none here.
    if (sites.length) redirect(`/projects/${sites[0].slug}`);
    if (state.guests.some((g) => g.id === me.id)) redirect('/haldiram');
    return (
      <section className="glass ps-box">
        <h1>No project is open to you</h1>
        <p className="meta">Your access to the project page was removed. Ask your contact at jouleWise if this is a mistake.</p>
        <form action={logout}><Submit className="btn" busy="Signing out…">Sign out</Submit></form>
      </section>
    );
  }
  const today = todayIST();
  const admin = team.role === 'admin';
  const name = (id: string) => state.users.find((u) => u.id === id)?.name ?? '';
  return (
    <div className="ps">
      <section className="folder ps-head">
        <div>
          <h1>Projects</h1>
          <p>{admin ? 'Every project, with its plan, key dates, tasks and team. Only the people on a project can open it.' : 'The projects you are on. Each has its plan, key dates, tasks and team.'}</p>
        </div>
      </section>
      <Notice sp={sp} />
      {admin && (
        <div className="ps-top">
          <details name="ps-add" open={sp.new === '1' || undefined}>
            <summary className="btn accent">New project</summary>
            <form action={newProject} className="grid" autoComplete="off">
              <label className="wide">Project name<input name="name" required minLength={3} maxLength={60} placeholder="Client or site name" /></label>
              <label className="wide">Place<input name="place" maxLength={80} /></label>
              <label>Starts<input type="date" name="start" required /></label>
              <label>Ends<input type="date" name="end" /></label>
              <label className="wide">Project lead
                <select name="leadId" defaultValue=""><option value="">Choose later</option>{state.users.filter((u) => u.active).sort((a, b) => a.name.localeCompare(b.name)).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
              </label>
              <label className="wide">About the project<textarea name="about" rows={3} maxLength={600} /></label>
              <div className="formacts"><Submit busy="Opening…">Open project</Submit><Cancel /></div>
            </form>
          </details>
        </div>
      )}
      {sites.length ? (
        <ul className="ps-cards">
          {sites.map((s) => {
            const sum = summary(s, today);
            const late = sum.lateActs.length + sum.lateTasks.length + sum.missedDates.length;
            const mine = s.tasks.filter((t) => t.status === 'open' && t.assigneeId === me.id).length;
            return (
              <li key={s.id}>
                <Link className="glass ps-card" href={`/projects/${s.slug}`}>
                  <span className="ps-over">{s.place || 'Project'}</span>
                  <b>{s.name}</b>
                  {isOpen(s) ? (
                    <>
                      <span className="meta">Team board: {mastersOf(s).filter((t) => t.status === 'open').length} open master {mastersOf(s).filter((t) => t.status === 'open').length === 1 ? 'task' : 'tasks'}{mine ? `, ${mine} of your sub-tasks open` : ''}</span>
                      <span className="meta">{crew(s, state).length} {crew(s, state).length === 1 ? 'person' : 'people'} on it</span>
                    </>
                  ) : (
                    <>
                  <span className="ps-meter go" role="img" aria-label={`${sum.percent}% done`}><i style={{ width: `${sum.percent}%` }} /></span>
                  <span className="meta">{sum.percent}% done, {sum.open} open {sum.open === 1 ? 'task' : 'tasks'}{mine ? `, ${mine} yours` : ''}</span>
                  <span className="meta">Lead: {name(s.leadId) || 'not chosen yet'}</span>
                  <span className="meta">{sum.next ? `Next key date: ${sum.next.title}, ${longDate(sum.next.date)}` : 'No key date ahead'}</span>
                    </>
                  )}
                  {late > 0 && <span className="chip bad">{late} late</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      ) : <p className="ps-empty">{admin ? 'No projects yet. Press New project to open one.' : 'You are not on a project yet. A project lead or an admin adds you.'}</p>}
    </div>
  );
}
