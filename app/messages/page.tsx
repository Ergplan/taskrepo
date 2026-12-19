import Link from 'next/link';
import { requireUser } from '../../lib/auth';
import { getState, type Message } from '../../lib/data';
import { sendMessage } from '../actions';
import { LinkHint, Reach, Seen, Submit } from '../client';
import { Notice, type Query } from '../ui';
import { Chat, type Room } from '../chat';
import { chatOn, clientKey, dmKey, history, overview } from '../../lib/chat';
import { clientNames } from '../../lib/ops';

const when = (at: number) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(at));

export default async function Messages({ searchParams }: { searchParams: Promise<Query> }) {
  const sp = await searchParams;
  const me = await requireUser();
  if (chatOn) return <TeamChat sp={sp} />;
  const { users, tasks, messages } = await getState();
  const mine = messages.filter((m) => m.fromId === me.id || m.toId === me.id);
  const otherOf = (m: Message) => (m.fromId === me.id ? m.toId : m.fromId);
  const last = new Map<string, Message>();
  const unread = new Map<string, number>();
  for (const m of mine) {
    last.set(otherOf(m), m);
    if (m.toId === me.id && !m.readAt) unread.set(m.fromId, (unread.get(m.fromId) ?? 0) + 1);
  }
  const people = users
    .filter((u) => u.id !== me.id && (u.active || last.has(u.id)))
    .sort((a, b) => (last.get(b.id)?.at ?? 0) - (last.get(a.id)?.at ?? 0) || a.name.localeCompare(b.name));
  const other = people.find((u) => u.id === sp.with) ?? people.find((u) => unread.has(u.id)) ?? people.find((u) => last.has(u.id));
  const thread = other ? mine.filter((m) => otherOf(m) === other.id).slice(-100).reverse() : [];
  const total = [...unread.values()].reduce((sum, n) => sum + n, 0);

  return (
    <>
      <section className="folder">
        <div>
          <h1>{total ? `${total} unread ${total === 1 ? 'message' : 'messages'}.` : 'No unread messages.'}</h1>
          <p>Private messages between you and one teammate. To ask about a task, use Ask for help on it.</p>
        </div>
      </section>
      <Notice sp={sp} />
      {people.length === 0 ? (
        <p className="glass empty">No teammates yet. An admin adds people on the Team page.</p>
      ) : (
        <div className="chat">
          <nav className="glass list people">
            {people.map((u) => (
              <Link key={u.id} href={`/messages?with=${u.id}`} aria-current={u.id === other?.id ? 'page' : undefined}>
                <b>{u.name}</b>
                <span>
                  <LinkHint />
                  {unread.has(u.id) && <b className="badge">{unread.get(u.id)}</b>}
                </span>
                <small className="meta">{last.get(u.id)?.text ?? 'No messages yet'}</small>
              </Link>
            ))}
          </nav>
          {other ? (
            <section className="glass thread">
              <Seen withId={other.id} unread={unread.get(other.id) ?? 0} />
              <div className="head">
                <h2>{other.name}</h2>
                <p className="tags">
                  <Reach person={{ id: other.id, name: other.name, email: other.email, phone: other.phone ?? '' }} />
                </p>
              </div>
              {thread.length === 0 ? (
                <p className="meta">No messages with {other.name.split(' ')[0]} yet.</p>
              ) : (
                <ol className="talk">
                  {thread.map((m) => {
                    const task = m.taskId ? tasks.find((t) => t.id === m.taskId) : undefined;
                    const sent = m.fromId === me.id;
                    return (
                      <li key={m.id} className={sent ? 'me' : ''}>
                        {task && <Link className="chip" href={`/?task=${task.id}`}>{task.title}</Link>}
                        <p>{m.text}</p>
                        <small>{when(m.at)}{sent ? (m.readAt ? ', seen' : ', sent') : ''}</small>
                      </li>
                    );
                  })}
                </ol>
              )}
              {other.active ? (
                <form action={sendMessage} className="stack">
                  <input type="hidden" name="toId" value={other.id} />
                  <input type="hidden" name="back" value={`/messages?with=${other.id}`} />
                  <input type="hidden" name="quiet" value="1" />
                  <label>
                    Message to {other.name.split(' ')[0]}
                    <textarea name="text" rows={2} required minLength={2} maxLength={2000} />
                  </label>
                  <Submit busy="Sending…">Send message</Submit>
                </form>
              ) : (
                <p className="meta">{other.name} is deactivated and cannot receive messages.</p>
              )}
            </section>
          ) : (
            <p className="glass empty">Pick a teammate to start a conversation.</p>
          )}
        </div>
      )}
    </>
  );
}

// The Slack-style chat, once the chat database is connected.
async function TeamChat({ sp }: { sp: Query & { c?: string } }) {
  const me = await requireUser();
  const state = await getState();
  const rooms: Room[] = [
    ...clientNames(state).map((name) => ({ key: clientKey(name), kind: 'client' as const, name })),
    ...state.users
      .filter((u) => u.id !== me.id)
      .map((u) => ({ key: dmKey(me.id, u.id), kind: 'dm' as const, name: u.name, userId: u.id, email: u.email, phone: u.phone ?? '', active: u.active })),
  ];
  let over: Awaited<ReturnType<typeof overview>>;
  try {
    over = await overview(state, me);
  } catch (e) {
    console.error('chat: overview failed', e);
    return <p className="glass empty">The chat could not reach its database just now. Reload in a minute.</p>;
  }
  // Deactivated people only show when there is history with them.
  const shown = rooms.filter((r) => r.kind === 'client' || r.active || over.has(r.key));
  const asked = typeof sp.c === 'string' ? sp.c : sp.with ? dmKey(me.id, String(sp.with)) : '';
  const latest = [...over.entries()].sort((a, b) => b[1].last.at - a[1].last.at)[0]?.[0];
  const start = shown.find((r) => r.key === asked)?.key ?? shown.find((r) => r.kind === 'dm' && over.get(r.key)?.unread)?.key ?? shown.find((r) => over.get(r.key)?.unread)?.key ?? (latest && shown.some((r) => r.key === latest) ? latest : shown[0]?.key ?? '');
  const first = start ? await history(state, start) : [];
  const people = Object.fromEntries(state.users.map((u) => [u.id, u.name]));
  const tasks = Object.fromEntries(state.tasks.map((t) => [t.id, t.title]));
  const plain = Object.fromEntries([...over].map(([k, v]) => [k, { unread: v.unread, at: v.last.at, body: v.last.body, byId: v.last.byId, files: v.last.files.length }]));
  return (
    <>
      <Notice sp={sp} />
      <h1 className="sr">Messages</h1>
      <Chat key={start} meId={me.id} rooms={shown} start={start} first={first} over={plain} people={people} tasks={tasks} />
    </>
  );
}
