import { redirect } from 'next/navigation';
import { getUsers } from '../../lib/data';
import { setup } from '../actions';
import { Submit } from '../client';
import { Notice, PasswordFields, type Query } from '../ui';

export default async function Setup({ searchParams }: { searchParams: Promise<Query> }) {
  const sp = await searchParams;
  if ((await getUsers()).length) redirect('/login');
  return (
    <section className="glass">
      <h1>Set up the first <span className="hl">admin</span>.</h1>
      <p className="hint">This page works once. The admin then adds everyone else from the Team page.</p>
      <Notice sp={sp} />
      <form action={setup} className="stack">
        <label>
          Setup code
          <input name="code" required autoComplete="off" />
        </label>
        <label>
          Your name
          <input name="name" required minLength={2} maxLength={80} autoComplete="name" />
        </label>
        <label>
          Work email
          <input type="email" name="email" required autoComplete="username" />
        </label>
        <PasswordFields />
        <Submit className="btn primary" busy="Creating…">Create admin account</Submit>
      </form>
    </section>
  );
}
