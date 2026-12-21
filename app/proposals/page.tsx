import Link from 'next/link';
import { requireUser } from '../../lib/auth';
import { chatOn } from '../../lib/chat';
import { getState, shortDate } from '../../lib/data';
import { clientNames } from '../../lib/ops';
import { issuers, proposals, rupees, STATUSES, totals } from '../../lib/proposals';
import type { Query } from '../ui';
import { Filter } from './bits';
import './pr.css';

export const metadata = { title: 'Proposals · jouleWise Tasks' };

// Proposals: every proposal the team has made, newest first, by client and status.
export default async function ProposalsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const sp = await searchParams;
  const me = await requireUser();
  const state = await getState();
  if (!chatOn) return <div className="pr"><p className="glass pr-empty">Proposals need the app's database, which is not connected here.</p></div>;
  const client = typeof sp.client === 'string' ? sp.client : '';
  const status = typeof sp.status === 'string' ? sp.status : '';
  const [all, heads] = await Promise.all([proposals(client), issuers()]);
  const list = all.filter((p) => !status || p.status === status);
  const name = (id: string) => state.users.find((u) => u.id === id)?.name ?? 'Someone';
  return (
    <div className="pr">
      <section className="folder pr-head">
        <div>
          <h1>Proposals</h1>
          <p>Tick standard scope blocks for a client, adjust the wording and fees, and download it as Word or PDF on a jouleWise or Aayuda letterhead.</p>
        </div>
      </section>
      <div className="pr-tools">
        <Link className="btn primary" href={`/proposals/new${client ? `?client=${encodeURIComponent(client)}` : ''}`}>New proposal</Link>
        <Link className="btn" href="/proposals/blocks">Block library</Link>
        {me.role === 'admin' && <Link className="btn" href="/proposals/letterheads">Letterheads</Link>}
        <Filter clients={clientNames(state)} client={client} status={status} statuses={[...STATUSES]} />
      </div>
      {list.length ? (
        <ul className="glass pr-list">
          {list.map((p) => {
            const t = totals(p);
            return (
              <li key={p.id}>
                <Link href={`/proposals/${p.id}`}>
                  <span className="pr-ref">{p.ref}{p.version > 1 ? ` · v${p.version}` : ''}</span>
                  <b>{[p.title, p.titleTail].filter(Boolean).join(' ')}</b>
                  <span className="pr-sub">{p.client} · {heads.find((i) => i.id === p.issuerId)?.short ?? ''} · {p.items.length} {p.items.length === 1 ? 'stage' : 'stages'} · {t.subtotal ? `₹${rupees(t.subtotal)} + GST` : 'no fixed fee yet'}</span>
                  <span className="pr-sub">Changed {shortDate(p.updatedAt)} by {name(p.updatedById)}</span>
                  <span className={`chip pr-st ${p.status}`}>{p.status[0].toUpperCase() + p.status.slice(1)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="glass pr-empty">{all.length ? 'No proposals with that status.' : client ? `No proposals for ${client} yet. Press New proposal to make one.` : 'No proposals yet. Press New proposal, pick the client and tick the scope.'}</p>
      )}
    </div>
  );
}
