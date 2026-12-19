import Link from 'next/link';
import { freshPeople, getPeople } from '../../../lib/data';
import { acceptInvite } from '../../actions';
import { Submit } from '../../client';
import { Notice, PasswordFields, type Query } from '../../ui';

type Props = { params: Promise<{ token: string }>; searchParams: Promise<Query> };

export default async function Invite({ params, searchParams }: Props) {
  const { token } = await params;
  const sp = await searchParams;
  const valid = (u: { active: boolean; invite: string | null; inviteExp: number }) => u.active && u.invite === token && u.inviteExp > Date.now();
  const user = (await getPeople()).find(valid) ?? (await freshPeople()).find(valid);
  if (!user) {
    return (
      <section className="glass">
        <h1>This link no longer <span className="hl">works</span>.</h1>
        <p className="hint">It has expired or was already used. Ask an admin for a new sign-in link.</p>
        <Link className="btn" href="/login">Go to sign in</Link>
      </section>
    );
  }
  return (
    <section className="glass">
      <h1>Welcome, {user.name.split(' ')[0]}. Choose a <span className="hl">password</span>.</h1>
      <p className="hint">You will sign in with {user.email}.</p>
      <Notice sp={sp} />
      <form action={acceptInvite} className="stack">
        <input type="hidden" name="token" value={token} />
        <PasswordFields />
        <Submit className="btn primary">Save password and sign in</Submit>
      </form>
    </section>
  );
}
