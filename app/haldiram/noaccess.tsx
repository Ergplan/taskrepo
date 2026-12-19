import Link from 'next/link';
import { getState } from '../../lib/data';

// Shown to a team member who opens a client page they have not been let into. The team's frame stays around it.
export async function NoAccess() {
  const admins = (await getState()).users.filter((u) => u.active && u.role === 'admin').map((u) => u.name);
  return (
    <section className="noaccess" aria-labelledby="noaccess-h">
      <span className="lockmark" aria-hidden="true">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
      </span>
      <h1 id="noaccess-h">The Haldiram page is open to selected people</h1>
      <p>
        You are not on its list yet. Ask an admin to let you in on Client page access
        {admins.length ? <>: {admins.join(', ')}.</> : '.'}
      </p>
      <Link className="btn" href="/">Back to tasks</Link>
    </section>
  );
}
