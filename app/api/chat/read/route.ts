import { currentUser } from '../../../../lib/auth';
import { canUse, chatOn, markRead } from '../../../../lib/chat';
import { getState } from '../../../../lib/data';

// Marks a conversation read up to now (it is on screen).
export async function POST(request: Request) {
  const me = await currentUser();
  if (!me || !chatOn) return new Response(null, { status: me ? 503 : 401 });
  const { c } = (await request.json().catch(() => ({}))) as { c?: string };
  const state = await getState();
  if (!c || !canUse(c, me, state)) return new Response(null, { status: 403 });
  await markRead(state, me.id, c);
  return new Response(null, { status: 204 });
}
