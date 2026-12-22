import { get, put } from '@vercel/blob';
import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';
import type { State, User } from './data';

// The team chat: direct messages between two people and one channel per client, kept in Postgres (Neon on Vercel).
// A channel is a key: "dm:<id>:<id>" (the two ids sorted) or "c:<client name>".
// Task comments on a client's tasks also appear in that client's channel.
// The app's own database in Singapore (TASKS_...) when it is connected; before that, the shared one in Washington.
const url = process.env.TASKS_DATABASE_URL || process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
export const chatOn = !!url;

const g = globalThis as unknown as { __jwSql?: postgres.Sql; __jwChatReady?: Promise<void> };
export function sql() {
  if (!url) throw new Error('The chat database is not connected.');
  const local = /localhost|127\.0\.0\.1|host=\//.test(url);
  // Speed: enough connections that a page's queries all go out at once (the Haldiram page sends eight together), and
  // they stay open for a few idle minutes, because opening a new secure connection costs several trips to the database.
  return (g.__jwSql ??= postgres(url, { max: 10, idle_timeout: 240, connect_timeout: 10, prepare: false, ssl: local ? false : 'require' }));
}

export type File = { id: string; name: string; type: string; size: number };
export type Msg = { id: string; channel: string; byId: string; body: string; taskId: string; kind: 'msg' | 'comment'; files: File[]; at: number };

export const dmKey = (a: string, b: string) => `dm:${[a, b].sort().join(':')}`;
export const clientKey = (name: string) => `c:${name}`;
export const newId = () => randomBytes(8).toString('hex');

// Who may read and post: a DM only its two people; a client channel everyone on the team.
export function canUse(channel: string, me: User, state: State) {
  if (channel.startsWith('dm:')) {
    const [, a, b] = channel.split(':');
    if (a === b || (me.id !== a && me.id !== b)) return false;
    const other = state.users.find((u) => u.id === (me.id === a ? b : a));
    return !!other;
  }
  if (channel.startsWith('c:')) return channel.length > 2;
  return false;
}

// Tables are made on first use, and the messages and comments kept before the chat existed are copied in once.
export function ready(state: State) {
  return (g.__jwChatReady ??= setUp(state).catch((e) => {
    g.__jwChatReady = undefined;
    throw e;
  }));
}

async function setUp(state: State) {
  const db = sql();
  // One query to see the tables are there (each trip to the database is about 0.2 s), before making any.
  try {
    if ((await db`select 1 from chat_meta where k = 'copied'`).length) return;
  } catch {}
  await db`create table if not exists chat_msgs (
    id text primary key, channel text not null, by_id text not null, body text not null default '',
    task_id text not null default '', kind text not null default 'msg', files jsonb not null default '[]', at bigint not null)`;
  await db`create index if not exists chat_msgs_channel_at on chat_msgs (channel, at)`;
  await db`create table if not exists chat_reads (user_id text not null, channel text not null, at bigint not null, primary key (user_id, channel))`;
  await db`create table if not exists chat_meta (k text primary key, v text not null)`;
  await db.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(4207)`;
    const done = await tx`select 1 from chat_meta where k = 'copied'`;
    if (done.length) return;
    const rows = [
      ...state.messages.map((m) => ({ id: `m-${m.id}`, channel: dmKey(m.fromId, m.toId), by_id: m.fromId, body: m.text, task_id: m.taskId, kind: 'msg', files: tx.json([]), at: m.at })),
      ...state.tasks.flatMap((t) => (t.project ? (t.comments ?? []).map((c) => ({ id: `cm-${c.id}`, channel: clientKey(t.project), by_id: c.byId, body: c.text, task_id: t.id, kind: 'comment', files: tx.json([]), at: c.at })) : [])),
    ];
    for (let i = 0; i < rows.length; i += 500) {
      const part = rows.slice(i, i + 500);
      await tx`insert into chat_msgs ${tx(part, 'id', 'channel', 'by_id', 'body', 'task_id', 'kind', 'files', 'at')} on conflict (id) do nothing`;
    }
    const seen = new Map<string, number>();
    for (const m of state.messages) if (m.readAt) {
      const key = `${m.toId}|${dmKey(m.fromId, m.toId)}`;
      seen.set(key, Math.max(seen.get(key) ?? 0, m.at));
    }
    for (const [key, at] of seen) {
      const [user_id, channel] = key.split('|');
      await tx`insert into chat_reads ${tx({ user_id, channel, at })} on conflict (user_id, channel) do update set at = greatest(chat_reads.at, excluded.at)`;
    }
    await tx`insert into chat_meta ${tx({ k: 'copied', v: String(Date.now()) })}`;
  });
}

const row = (r: Record<string, unknown>): Msg => ({
  id: String(r.id), channel: String(r.channel), byId: String(r.by_id), body: String(r.body), taskId: String(r.task_id),
  kind: r.kind === 'comment' ? 'comment' : 'msg', files: (typeof r.files === 'string' ? JSON.parse(r.files) : r.files) as File[], at: Number(r.at),
});

export async function post(state: State, m: Omit<Msg, 'id' | 'at'> & { id?: string; at?: number }) {
  await ready(state);
  const msg: Msg = { ...m, id: m.id ?? newId(), at: m.at ?? Date.now() };
  await sql()`insert into chat_msgs ${sql()({ id: msg.id, channel: msg.channel, by_id: msg.byId, body: msg.body, task_id: msg.taskId, kind: msg.kind, files: sql().json(msg.files as unknown as postgres.JSONValue), at: msg.at })} on conflict (id) do nothing`;
  // Writing in a channel means you have read it up to now.
  await markRead(state, msg.byId, msg.channel, msg.at);
  return msg;
}

// The newest messages of a channel (or those after `after`, for the live updates, or before `before`, for older history).
export async function history(state: State, channel: string, opts: { after?: number; before?: number; limit?: number } = {}) {
  await ready(state);
  const limit = Math.min(200, opts.limit ?? 80);
  const db = sql();
  const rows = opts.after
    ? await db`select * from chat_msgs where channel = ${channel} and at > ${opts.after} order by at asc limit ${limit}`
    : opts.before
      ? await db`select * from chat_msgs where channel = ${channel} and at < ${opts.before} order by at desc limit ${limit}`
      : await db`select * from chat_msgs where channel = ${channel} order by at desc limit ${limit}`;
  const list = rows.map(row);
  return opts.after ? list : list.reverse();
}

export async function markRead(state: State, userId: string, channel: string, at = Date.now()) {
  await ready(state);
  await sql()`insert into chat_reads ${sql()({ user_id: userId, channel, at })} on conflict (user_id, channel) do update set at = greatest(chat_reads.at, excluded.at)`;
}

// For the left side of the chat: each channel this person can see, with its last message and how many are unread.
export async function overview(state: State, me: User) {
  await ready(state);
  const db = sql();
  const rows = await db`
    select m.channel, m.body, m.by_id, m.at, m.kind, m.files,
      (select count(*) from chat_msgs u where u.channel = m.channel and u.by_id <> ${me.id}
         and u.at > coalesce((select r.at from chat_reads r where r.user_id = ${me.id} and r.channel = m.channel), 0))::int as unread
    from (select distinct on (channel) * from chat_msgs
          where channel like 'c:%' or channel like ${`dm:${me.id}:%`} or channel like ${`dm:%:${me.id}`}
          order by channel, at desc) m`;
  return new Map(rows.map((r) => [String(r.channel), { last: row(r), unread: Number(r.unread) }]));
}

// Unread direct messages, for the badge in the menu and for Claude's brief.
export async function unreadDms(state: State, me: User) {
  if (!chatOn) return [] as Msg[];
  await ready(state);
  const db = sql();
  const rows = await db`
    select m.* from chat_msgs m
    where (m.channel like ${`dm:${me.id}:%`} or m.channel like ${`dm:%:${me.id}`}) and m.by_id <> ${me.id}
      and m.at > coalesce((select r.at from chat_reads r where r.user_id = ${me.id} and r.channel = m.channel), 0)
    order by m.at asc limit 200`;
  return rows.map(row);
}

// A client renamed: its channel follows it.
export async function renameClient(state: State, from: string, to: string) {
  if (!chatOn || from === to) return;
  await ready(state);
  await sql()`update chat_msgs set channel = ${clientKey(to)} where channel = ${clientKey(from)}`;
  await sql()`delete from chat_reads r where r.channel = ${clientKey(from)} and exists (select 1 from chat_reads x where x.user_id = r.user_id and x.channel = ${clientKey(to)})`;
  await sql()`update chat_reads set channel = ${clientKey(to)} where channel = ${clientKey(from)}`;
}

// Attachments live in the private Blob store (or a local folder when testing), and are only served to signed-in people.
const MAX = 4 * 1024 * 1024;
const local = path.join(process.cwd(), '.data', 'files');
export async function saveFile(file: globalThis.File): Promise<File> {
  if (file.size > MAX) throw new Error(`${file.name} is larger than 4 MB.`);
  const id = newId();
  const name = file.name.replace(/[^\w.\- ()]+/g, '_').slice(-120) || 'file';
  const bytes = Buffer.from(await file.arrayBuffer());
  const type = file.type || 'application/octet-stream';
  if (process.env.BLOB_READ_WRITE_TOKEN) await put(`chat/${id}`, bytes, { access: 'private', contentType: type, addRandomSuffix: false });
  else {
    await fs.mkdir(local, { recursive: true });
    await fs.writeFile(path.join(local, id), bytes);
  }
  return { id, name, type, size: file.size };
}
export async function readFile(id: string): Promise<Buffer | null> {
  if (!/^[0-9a-f]{16}$/.test(id)) return null;
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    const found = await get(`chat/${id}`, { access: 'private' });
    if (!found || found.statusCode !== 200 || !found.stream) return null;
    return Buffer.from(await new Response(found.stream).arrayBuffer());
  }
  try {
    return await fs.readFile(path.join(local, id));
  } catch {
    return null;
  }
}
// Finds the message a file belongs to, so it is only served to people who can see that channel.
export async function fileOwner(state: State, id: string) {
  await ready(state);
  const rows = await sql()`select * from chat_msgs where files @> ${sql().json([{ id }])} limit 1`;
  return rows.length ? row(rows[0]) : null;
}
