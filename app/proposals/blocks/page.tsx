import Link from 'next/link';
import { requireUser } from '../../../lib/auth';
import { blocks } from '../../../lib/proposals';
import { Library } from '../library';
import '../pr.css';

export const metadata = { title: 'Block library · jouleWise Tasks' };

export default async function BlocksPage() {
  const me = await requireUser();
  return (
    <div className="pr">
      <p className="pr-back"><Link href="/proposals">← Proposals</Link></p>
      <section className="folder pr-head">
        <div>
          <h1>Block library</h1>
          <p>The standard stages of work that proposals are made from. {me.role === 'admin' ? 'Changes here apply to new proposals and to blocks ticked from now on; proposals already made keep their own wording.' : 'Only admins change these; in a proposal you can still change the wording and fees for that client.'}</p>
        </div>
      </section>
      <Library initial={await blocks()} admin={me.role === 'admin'} />
    </div>
  );
}
