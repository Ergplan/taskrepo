import { currentUser } from '../../../lib/auth';
import { agentOn, cleanHistory, fileToken, turn, type FileMeta } from '../../../lib/agent';
import { saveFile } from '../../../lib/chat';

// The agent's one door: a message (with up to 5 files) or answers to its proposals. The conversation comes and goes
// with each call; files are saved here and stand in the conversation as signed tokens.
export const dynamic = 'force-dynamic';
export const maxDuration = 300;
const no = (status: number, error: string) => Response.json({ error }, { status });

export async function POST(request: Request) {
  const me = await currentUser();
  if (!me) return no(401, 'Sign in first.');
  if (!agentOn()) return no(503, 'The agent is not switched on yet. An admin adds ANTHROPIC_API_KEY to the app on Vercel.');
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return no(400, 'That could not be read. Files must be under 4 MB in all.');
  }
  let history;
  let decisions: Record<string, string> = {};
  try {
    history = cleanHistory(JSON.parse(String(form.get('history') ?? '[]')));
    decisions = JSON.parse(String(form.get('decisions') ?? '{}')) ?? {};
  } catch {
    return no(400, 'The conversation could not be read. Start a new one.');
  }
  const uploads = form.getAll('files').filter((f): f is File => typeof f !== 'string' && f.size > 0);
  if (uploads.length > 5) return no(400, 'Attach up to 5 files at a time.');
  const files: { token: string; meta: FileMeta }[] = [];
  try {
    for (const f of uploads) {
      const saved = await saveFile(f);
      files.push({ token: fileToken(me, saved), meta: saved });
    }
  } catch (e) {
    return no(400, e instanceof Error ? e.message : 'A file could not be saved.');
  }
  const text = String(form.get('text') ?? '').replace(/\r\n?/g, '\n');
  const taskId = String(form.get('taskId') ?? '').slice(0, 40);
  try {
    const out = await turn(me, history, { text, files, decisions, taskId });
    return Response.json({ ...out, uploaded: files.map((f) => ({ ...f.meta, token: f.token })) }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    console.error('agent: turn failed', e);
    return no(500, 'Something went wrong on the server. Try again.');
  }
}
