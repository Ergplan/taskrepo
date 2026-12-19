import Link from 'next/link';
import { requireUser } from '../../lib/auth';
import { getState } from '../../lib/data';
import { activityOf } from '../../lib/ops';
import { SeenAll } from '../client';
import { Notice, type Query } from '../ui';

const when = (at: number) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(at));

export default async function Activity({ searchParams }: { searchParams: Promise<Query> }) {
  const sp = await searchParams;
  const me = await requireUser();
  const state = await getState();
  const events = activityOf(state, me);
  const fresh = events.filter((e) => e.at > (me.seenAt ?? 0)).length;
  const nameOf = (id: string) => state.users.find((u) => u.id === id)?.name ?? 'Someone';
  return (
    <>
      <section className="folder">
        <div>
          <h1>{fresh ? `${fresh} new for you.` : 'You are all caught up.'}</h1>
          <p>Tasks given to you, comments, closings, ratings and shout-outs that concern you.</p>
        </div>
      </section>
      <Notice sp={sp} />
      {events.length === 0 ? (
        <p className="glass empty">Nothing yet. When someone assigns you a task or comments on one, it shows here.</p>
      ) : (
        <ul className="glass list feed">
          {events.map((e, i) => (
            <li key={`${e.taskId}-${e.at}-${i}`} className={e.at > (me.seenAt ?? 0) ? 'task new' : 'task'}>
              <p>
                <b>{nameOf(e.byId)}</b> {e.text}
              </p>
              <p className="meta">
                <Link href={`/?task=${e.taskId}`}>{e.title}</Link>, {when(e.at)}
              </p>
            </li>
          ))}
        </ul>
      )}
      {fresh > 0 && <SeenAll />}
    </>
  );
}
