import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireUser } from '../../../lib/auth';
import { issuers } from '../../../lib/proposals';
import { Letterheads } from '../heads';
import '../pr.css';

export const metadata = { title: 'Letterheads · jouleWise Tasks' };

export default async function LetterheadsPage() {
  const me = await requireUser();
  if (me.role !== 'admin') redirect('/proposals');
  return (
    <div className="pr">
      <p className="pr-back"><Link href="/proposals">← Proposals</Link></p>
      <section className="folder pr-head">
        <div>
          <h1>Letterheads</h1>
          <p>The companies that issue proposals: logo, colour, address, signatories, why-us points, standard terms and references. Each proposal picks one.</p>
        </div>
      </section>
      <Letterheads initial={await issuers()} />
    </div>
  );
}
