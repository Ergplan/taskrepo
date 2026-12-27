import { redirect } from 'next/navigation';
import { anyUser, currentUser } from '../../lib/auth';
import { hasUsers } from '../../lib/data';
import { login } from '../actions';
import { Submit } from '../client';
import { Notice, type Query } from '../ui';

export default async function Login({ searchParams }: { searchParams: Promise<Query> }) {
  const sp = await searchParams;
  const next = (sp.next ?? '').startsWith('/oauth/authorize?') ? (sp.next as string) : '';
  if (await currentUser()) redirect(next || '/');
  const other = await anyUser(); // signed in but not on the team: a client's person on a project, or one of Haldiram's people
  if (other) redirect(other.site ? '/projects' : '/haldiram');
  if (!(await hasUsers())) redirect('/setup');
  return (
    <section className="glass">
      <h1>{next ? 'Sign in to connect your Claude.' : <>Sign in to see your <span className="hl">tasks</span>.</>}</h1>
      <Notice sp={sp} />
      <form action={login} className="stack">
        {next && <input type="hidden" name="next" value={next} />}
        <label>
          Email
          <input type="email" name="email" required autoComplete="username" />
        </label>
        <label>
          Password
          <input type="password" name="password" required autoComplete="current-password" />
        </label>
        <Submit className="btn primary" busy="Signing in…">Sign in</Submit>
      </form>
      <p className="hint">Forgot your password? Ask an admin for a new sign-in link.</p>
    </section>
  );
}
