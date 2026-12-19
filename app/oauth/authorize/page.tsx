import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { currentUser } from '../../../lib/auth';
import { clientOf } from '../../../lib/claude';
import { Submit } from '../../client';
import { allowClaude } from '../../more';
import type { Query } from '../../ui';

// The page a person sees when their Claude asks to connect: sign in if needed, then Allow or Deny.
export default async function Authorize({ searchParams }: { searchParams: Promise<Query> }) {
  const sp = await searchParams;
  const here = `/oauth/authorize?${new URLSearchParams(Object.entries(sp).filter(([, v]) => typeof v === 'string') as [string, string][]).toString()}`;
  const client = clientOf(sp.client_id ?? '');
  const redirectUri = sp.redirect_uri ?? '';
  const problem = !client
    ? 'This connection request did not come from Claude.'
    : !client.returns(redirectUri)
      ? 'This connection request has a return address that is not Claude.'
      : sp.response_type !== 'code' || !sp.code_challenge || sp.code_challenge_method !== 'S256'
        ? 'This connection request is incomplete. Start again from Claude.'
        : '';
  if (problem) {
    return (
      <section className="glass">
        <h1>Cannot connect.</h1>
        <p className="notice bad">{problem}</p>
      </section>
    );
  }
  const me = await currentUser();
  if (!me) redirect(`/login?next=${encodeURIComponent(here)}`);
  await headers();
  return (
    <section className="glass">
      <h1>Connect your Claude to jouleWise Tasks?</h1>
      <p>
        Signed in as <b>{me.name}</b> ({me.email}). Your Claude will be able to see the team&rsquo;s tasks and clients, and to create, start,
        comment on and close tasks as you, with the same rights you have here.
      </p>
      <p className="hint">You can disconnect it any time under Account.</p>
      <form action={allowClaude} className="acts">
        {['client_id', 'redirect_uri', 'state', 'code_challenge'].map((k) => <input key={k} type="hidden" name={k} value={sp[k] ?? ''} />)}
        <Submit className="btn primary" busy="Connecting…">Allow</Submit>
        <button className="btn ghost" name="deny" value="1">Deny</button>
      </form>
    </section>
  );
}
