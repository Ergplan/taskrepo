import Link from 'next/link';
import { redirect } from 'next/navigation';
import { accessOf, PAGES } from '../../lib/access';
import { requireUser } from '../../lib/auth';
import { chatOn } from '../../lib/chat';
import { getState } from '../../lib/data';
import { snapshot } from '../../lib/hx';
import { Cancel, Submit } from '../client';
import { Notice, type Query } from '../ui';
import { setAccess } from './actions';

export const metadata = { title: 'Client page access · jouleWise Tasks' };

const WHY = {
  super: 'Admin of jouleWise Tasks: always',
  'page-admin': 'Admin of this page',
  granted: 'Can open',
  none: 'No access',
} as const;

// Admins choose which team members may open each client page. Client's own people are managed on the page itself.
export default async function Access({ searchParams }: { searchParams: Promise<Query> }) {
  const sp = await searchParams;
  const me = await requireUser();
  if (me.role !== 'admin') redirect('/');
  const state = await getState();
  const team = state.users.filter((u) => u.active).sort((a, b) => a.name.localeCompare(b.name));
  // How many open Haldiram tasks each person owns, so nobody who is working there is taken off by mistake.
  const owns = new Map<string, number>();
  if (chatOn) {
    try {
      for (const t of (await snapshot()).tasks) if (t.status !== 'done' && t.ownerId) owns.set(t.ownerId, (owns.get(t.ownerId) ?? 0) + 1);
    } catch {}
  }
  return (
    <>
      <section className="folder">
        <div>
          <h1>Client page access</h1>
          <p>Client pages are shared with a client&rsquo;s own people. Everyone on the team sees them in the left menu, but only the people you let in here can open them. Admins of jouleWise Tasks always can.</p>
        </div>
      </section>
      <Notice sp={sp} />
      {PAGES.map((page) => {
        const inside = team.filter((u) => accessOf(u, page.key) !== 'none').length;
        const guests = state.guests.filter((g) => g.active).length;
        return (
          <section key={page.key} className="accesspage" aria-labelledby={`page-${page.key}`}>
            <header>
              <span className="pagemark" aria-hidden="true">{page.letter}</span>
              <div>
                <h2 id={`page-${page.key}`}>{page.name} page</h2>
                <p className="meta">
                  {inside} of {team.length} on the team can open it{page.key === 'haldiram' ? `, with ${guests} ${guests === 1 ? 'person' : 'people'} from Haldiram (added on the page's People tab)` : ''}.
                  {' '}<Link href={page.href}>Open the page</Link>
                </p>
              </div>
            </header>
            <ul className="glass list">
              {team.map((u) => {
                const why = accessOf(u, page.key);
                const n = owns.get(u.id) ?? 0;
                return (
                  <li key={u.id} className="task accessrow">
                    <div className="head">
                      <h3>{u.name}{u.id === me.id ? ' (you)' : ''}</h3>
                      <p className="tags">
                        <span className={`chip ${why === 'none' ? '' : 'good'}`}>{WHY[why]}</span>
                        {n > 0 && <span className={`chip ${why === 'none' ? 'warn' : ''}`}>Owns {n} open {n === 1 ? 'task' : 'tasks'} there</span>}
                      </p>
                    </div>
                    {why === 'none' && (
                      <form action={setAccess}>
                        <input type="hidden" name="id" value={u.id} />
                        <input type="hidden" name="page" value={page.key} />
                        <input type="hidden" name="on" value="yes" />
                        <Submit className="btn sm accent" busy="Saving…">Let in</Submit>
                      </form>
                    )}
                    {(why === 'granted' || why === 'page-admin') && (
                      <details className="accessoff">
                        <summary className="btn sm">Take off</summary>
                        <form action={setAccess} className="stack confirmbox">
                          <input type="hidden" name="id" value={u.id} />
                          <input type="hidden" name="page" value={page.key} />
                          <input type="hidden" name="on" value="no" />
                          <p>{u.name} will no longer be able to open the {page.name} page{why === 'page-admin' ? ' or manage it' : ''}, and stops getting its emails.{n ? ` Their ${n} open ${n === 1 ? 'task there keeps' : 'tasks there keep'} them as owner until someone changes it.` : ''}</p>
                          <div className="formacts">
                            <Submit className="btn sm danger" busy="Saving…">Take off</Submit>
                            <Cancel small />
                          </div>
                        </form>
                      </details>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </>
  );
}
