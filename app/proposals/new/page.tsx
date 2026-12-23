import Link from 'next/link';
import { requireUser } from '../../../lib/auth';
import { getState } from '../../../lib/data';
import { clientNames } from '../../../lib/ops';
import { blocks, issuers, rupees } from '../../../lib/proposals';
import { AREAS } from '../../../lib/pr-seed';
import { TYPES, typeOf } from '../../../lib/pr-types';
import { Submit } from '../../client';
import { ClientPick } from '../../pick';
import type { Query } from '../../ui';
import { startProposal } from '../actions';
import '../pr.css';

export const metadata = { title: 'New proposal · jouleWise Tasks' };

// Starting a proposal: the client, whose letterhead, and the scope blocks to start from (more can be ticked later).
export default async function NewProposal({ searchParams }: { searchParams: Promise<Query> }) {
  const sp = await searchParams;
  await requireUser();
  const state = await getState();
  const [heads, lib] = await Promise.all([issuers(), blocks()]);
  const client = typeof sp.client === 'string' ? sp.client : '';
  const error = typeof sp.error === 'string' ? sp.error : '';
  const type = typeOf(sp.type);
  // A type pre-ticks the standard blocks it starts from (for a retainer, the person picks which retainer).
  const ticked = (b: (typeof lib)[number]) => !!type && type.blocks.some((t) => t.toLowerCase() === b.title.toLowerCase());
  const typeLink = (id: string) => `/proposals/new?${new URLSearchParams({ ...(id ? { type: id } : {}), ...(client ? { client } : {}) })}`;
  const areas = type?.area ? [type.area, ...AREAS.filter((a) => a !== type.area)] : [...AREAS];
  const fee = (b: (typeof lib)[number]) => {
    const f = b.fees[0];
    if (!f) return 'Included';
    if (f.kind === 'free') return 'Free of cost';
    if (f.kind === 'variable') return f.rateText;
    return f.rate ? `₹${rupees(f.rate)} ${f.basis.toLowerCase()}` : 'Set a fee';
  };
  return (
    <div className="pr">
      <p className="pr-back"><Link href="/proposals">← Proposals</Link></p>
      <form action={startProposal} className="glass pr-new" key={type?.id ?? 'free'} autoComplete="off">
        <h1>New proposal</h1>
        {error && <p className="notice bad" role="alert">{error}</p>}
        <input type="hidden" name="type" value={type?.id ?? ''} />
        <h2>What kind of proposal</h2>
        <nav className="pr-types" aria-label="Kind of proposal">
          {TYPES.map((t) => (
            <Link key={t.id} href={typeLink(t.id)} className={`pr-type${type?.id === t.id ? ' on' : ''}`} aria-current={type?.id === t.id ? 'true' : undefined}>
              <b>{t.name}</b>
              <small>{t.line}</small>
            </Link>
          ))}
          <Link href={typeLink('')} className={`pr-type${type ? '' : ' on'}`} aria-current={type ? undefined : 'true'}>
            <b>Build it from blocks</b>
            <small>Tick any standard blocks yourself.</small>
          </Link>
        </nav>
        {type && (
          <div className="pr-asks">
            <b>Have these ready for a {type.name.toLowerCase()} proposal</b>
            <ul>{type.asks.map((a) => <li key={a}>{a}</li>)}</ul>
          </div>
        )}
        <div className="pr-row">
          <ClientPick key={client} clients={clientNames(state)} value={client} />
          <fieldset className="pr-heads">
            <legend>Letterhead</legend>
            {heads.map((h, i) => (
              <label key={h.id} className="pr-radio">
                <input type="radio" name="issuerId" value={h.id} defaultChecked={i === 0} required />
                <span>{h.legal}</span>
              </label>
            ))}
          </fieldset>
        </div>
        <h2>{type?.area ? `Tick the ${type.name.toLowerCase()}` : type ? 'The scope it starts from (change it if needed)' : 'Tick the scope'}</h2>
        <div className="pr-areas">
          {areas.map((area) => (
            <fieldset key={area} className="pr-area">
              <legend>{area}</legend>
              {lib.filter((b) => b.area === area).map((b) => (
                <label key={b.id} className="pr-tick">
                  <input type="checkbox" name="block" value={b.id} defaultChecked={ticked(b)} />
                  <span><b>{b.title}</b><small>{b.timing} · {fee(b)}</small></span>
                </label>
              ))}
            </fieldset>
          ))}
          {lib.some((b) => !AREAS.includes(b.area as never)) && (
            <fieldset className="pr-area">
              <legend>Other</legend>
              {lib.filter((b) => !AREAS.includes(b.area as never)).map((b) => (
                <label key={b.id} className="pr-tick"><input type="checkbox" name="block" value={b.id} /><span><b>{b.title}</b><small>{b.timing}</small></span></label>
              ))}
            </fieldset>
          )}
        </div>
        <div className="pr-actions">
          <Submit className="btn primary" busy="Making it…">Make the proposal</Submit>
          <Link className="btn ghost" href="/proposals">Cancel</Link>
        </div>
      </form>
    </div>
  );
}
