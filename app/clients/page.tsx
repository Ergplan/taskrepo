import Link from 'next/link';
import { requireUser } from '../../lib/auth';
import { NONE, shelfOf } from '../../lib/board';
import { chatOn, clientKey, overview } from '../../lib/chat';
import { getState, today } from '../../lib/data';
import { DeleteClient, FolderSettings, Logo, NewClient } from '../board';
import { clientNames } from '../../lib/ops';
import { Notice, type Query } from '../ui';
import { check } from '../../lib/tidy';
import { apartClients, tidyData } from '../more';
import { Submit } from '../client';
import './clients.css';

// Every client in one place: its folder with what is open, overdue and due this week, who is on it,
// and the latest line of its chat. A card opens the client's folder.
const when = (at: number) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(at));

export default async function Clients({ searchParams }: { searchParams: Promise<Query> }) {
  const sp = await searchParams;
  const me = await requireUser();
  const state = await getState();
  const shelf = shelfOf(state).filter((f) => f.key && f.key !== NONE);
  const now = today();
  const week = new Date(Date.parse(`${now}T00:00:00Z`) + 6 * 864e5).toISOString().slice(0, 10);
  let talk = new Map<string, { last: { body: string; byId: string; at: number; files: unknown[] }; unread: number }>();
  if (chatOn) {
    try {
      talk = await overview(state, me);
    } catch (e) {
      console.error('chat: clients overview failed', e);
    }
  }
  const nameOf = (id: string) => (id === me.id ? 'You' : state.users.find((u) => u.id === id)?.name.split(' ')[0] ?? 'Someone');
  const initials = (id: string) => (state.users.find((u) => u.id === id)?.name ?? '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const totalOpen = shelf.reduce((n, f) => n + f.open, 0);
  const all = clientNames(state);
  const admin = me.role === 'admin';
  // Admins see the data check: clients spelled two ways, tasks naming a client with no folder, tasks without a client.
  const issues = admin ? check(structuredClone(state), false).found : [];
  const canFix = issues.some((f) => f.fix);
  return (
    <>
      <section className="top">
        <div className="toptext">
          <h1>{shelf.length} {shelf.length === 1 ? 'client' : 'clients'}, {totalOpen} open {totalOpen === 1 ? 'task' : 'tasks'}.</h1>
          <p className="sub">Open a client to see its tasks and its chat.</p>
        </div>
      </section>
      <Notice sp={sp} />
      <div className="toolbar">
        <NewClient back="/clients" clients={all} />
      </div>
      {issues.length > 0 && (
        <section className="glass datacheck">
          <h2>Data check: {issues.length} {issues.length === 1 ? 'thing' : 'things'} to look at</h2>
          <ul>
            {issues.map((f, i) => (
              <li key={i}>
                {f.problem}{f.fix && <> <b>Repair:</b> {f.fix}</>}
                {f.pair && (
                  <form action={apartClients} className="inline">
                    <input type="hidden" name="a" value={f.pair[0]} />
                    <input type="hidden" name="b" value={f.pair[1]} />
                    <Submit className="btn ghost sm" busy="Saving…">They are different clients</Submit>
                  </form>
                )}
              </li>
            ))}
          </ul>
          {canFix && (
            <form action={tidyData}>
              <Submit busy="Repairing…">Repair these</Submit>
            </form>
          )}
        </section>
      )}
      {shelf.length === 0 ? (
        <p className="glass empty">No clients yet. Add the first with + New client.</p>
      ) : (
        <ul className="clientcards">
          {shelf.map((f) => {
            const open = state.tasks.filter((t) => t.project === f.key && t.status === 'open');
            const soon = open.filter((t) => t.due && t.due >= now && t.due <= week).length;
            const people = [...new Set(open.map((t) => t.assigneeId))];
            const chat = talk.get(clientKey(f.key));
            return (
              <li key={f.key}>
                <Link href={`/?project=${encodeURIComponent(f.key)}`} className={`clientcard${f.party ? ' party' : ''}`} data-client={f.key}>
                  <span className="cc-head">
                    <Logo folder={f} />
                    <b>{f.name}</b>
                    {chat?.unread ? <em className="badge" title="Unread chat messages">{chat.unread}</em> : null}
                  </span>
                  <span className="cc-nums">
                    <span><strong>{f.open}</strong> open</span>
                    <span className={f.late ? 'bad' : ''}><strong>{f.late}</strong> overdue</span>
                    <span title="Due in the next 7 days"><strong>{soon}</strong> due soon</span>
                  </span>
                  <span className="cc-people">
                    {people.length ? (
                      <>
                        {people.slice(0, 5).map((id) => <i key={id} className="avatar" title={state.users.find((u) => u.id === id)?.name}>{initials(id)}</i>)}
                        {people.length > 5 && <small>+{people.length - 5}</small>}
                      </>
                    ) : (
                      <small>No one has open work here</small>
                    )}
                  </span>
                  <span className="cc-chat">
                    {chat ? (
                      <>
                        <b>{nameOf(chat.last.byId)}:</b> {chat.last.body || 'shared a file'}
                        <small>{when(chat.last.at)}</small>
                      </>
                    ) : (
                      <small>No chat messages yet</small>
                    )}
                  </span>
                </Link>
                {(admin || state.folders.find((x) => x.name === f.key)?.byId === me.id) && (
                  <div className="clientacts">
                    <FolderSettings folder={f} back="/clients" admin={admin} label="Edit" clients={all} />
                    <DeleteClient folder={f} count={state.tasks.filter((t) => t.project === f.key).length} clients={all} admin={admin} back="/clients" />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
