import { currentUser } from '../../../lib/auth';
import { canUse, chatOn, history, post, saveFile, type File as Attached } from '../../../lib/chat';
import { getState } from '../../../lib/data';

// The chat's messages: GET reads a channel (newest page, newer than `after`, or older than `before`); POST sends one.
export const dynamic = 'force-dynamic';
const no = (status: number, error: string) => Response.json({ error }, { status });

export async function GET(request: Request) {
  const me = await currentUser();
  if (!me) return no(401, 'Sign in first.');
  if (!chatOn) return no(503, 'The chat database is not connected yet.');
  const q = new URL(request.url).searchParams;
  const channel = q.get('c') ?? '';
  const state = await getState();
  if (!canUse(channel, me, state)) return no(403, 'You cannot read that conversation.');
  const msgs = await history(state, channel, { after: Number(q.get('after')) || undefined, before: Number(q.get('before')) || undefined });
  return Response.json({ msgs }, { headers: { 'cache-control': 'no-store' } });
}

export async function POST(request: Request) {
  const me = await currentUser();
  if (!me) return no(401, 'Sign in first.');
  if (!chatOn) return no(503, 'The chat database is not connected yet.');
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return no(400, 'That message could not be read. Attachments must be under 4 MB.');
  }
  const channel = String(form.get('c') ?? '');
  const state = await getState();
  if (!canUse(channel, me, state)) return no(403, 'You cannot write in that conversation.');
  if (channel.startsWith('dm:')) {
    const [, a, b] = channel.split(':');
    const other = state.users.find((u) => u.id === (a === me.id ? b : a));
    if (!other?.active) return no(400, `${other?.name ?? 'That person'} is deactivated and cannot get messages.`);
  }
  const body = String(form.get('text') ?? '').replace(/\r\n?/g, '\n').trim().slice(0, 4000);
  const taskId = String(form.get('taskId') ?? '');
  const uploads = form.getAll('files').filter((f): f is File => typeof f !== 'string' && f.size > 0).slice(0, 5);
  if (!body && !uploads.length) return no(400, 'Write a message or attach a file.');
  const files: Attached[] = [];
  try {
    for (const f of uploads) files.push(await saveFile(f));
  } catch (e) {
    return no(400, e instanceof Error ? e.message : 'That file could not be saved.');
  }
  const msg = await post(state, { channel, byId: me.id, body, taskId: state.tasks.some((t) => t.id === taskId) ? taskId : '', kind: 'msg', files });
  return Response.json({ msg });
}
