import { currentUser } from '../../../../lib/auth';
import { chatOn, overview } from '../../../../lib/chat';
import { getState } from '../../../../lib/data';

// Unread counts and last messages for the chat's left side, refreshed every few seconds while the chat is open.
export const dynamic = 'force-dynamic';
export async function GET() {
  const me = await currentUser();
  if (!me || !chatOn) return new Response(null, { status: me ? 503 : 401 });
  const map = await overview(await getState(), me);
  return Response.json({ channels: Object.fromEntries([...map].map(([k, v]) => [k, { unread: v.unread, at: v.last.at, body: v.last.body, byId: v.last.byId, files: v.last.files.length }])) }, { headers: { 'cache-control': 'no-store' } });
}
