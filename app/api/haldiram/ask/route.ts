import { getState } from '../../../../lib/data';
import { cut, hxMeOrNull, peopleOf, rowsOf, snapshot } from '../../../../lib/hx';
import { aiOn, askOpenAI, describe, plainCut } from '../../../../lib/hx-agent';

// A typed question to the agent. Returns a short answer and the table of tasks it found.
export const maxDuration = 60;
export async function POST(request: Request) {
  const me = await hxMeOrNull();
  if (!me) return Response.json({ error: 'Sign in first.' }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { q?: string; history?: { role: 'user' | 'assistant'; text: string }[] };
  const q = String(body.q ?? '').trim().slice(0, 800);
  if (!q) return Response.json({ error: 'Ask a question first.' }, { status: 400 });
  const history = (Array.isArray(body.history) ? body.history : []).filter((h) => (h.role === 'user' || h.role === 'assistant') && typeof h.text === 'string').map((h) => ({ role: h.role, text: h.text.slice(0, 2000) }));
  const snap = await snapshot();
  const people = peopleOf(await getState());
  if (aiOn()) {
    try {
      const out = await askOpenAI(q, history, snap, people, me.user.id);
      return Response.json({ ...out, ai: true });
    } catch (e) {
      console.error('hx ask:', e);
    }
  }
  const c = plainCut(q, snap, people);
  const rows = rowsOf(snap, cut(snap, c, people), people);
  const what = describe(c, people);
  const answer = `${rows.length} ${rows.length === 1 ? 'task matches' : 'tasks match'}${what ? ` (${what})` : ''}.${aiOn() ? ' The AI assistant did not answer just now, so this is a plain search.' : ''}`;
  return Response.json({ answer, rows, cuts: [c], ai: false });
}
