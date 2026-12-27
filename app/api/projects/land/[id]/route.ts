import { anyUser } from '../../../../../lib/auth';
import { readFile } from '../../../../../lib/chat';
import { getState } from '../../../../../lib/data';
import { designsOf } from '../../../../../lib/site-studio';
import { allSites, seatOf } from '../../../../../lib/sites';

// The picture a design's land was marked on: ?site=<project>&design=<design>. Only for people who can see that design.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await anyUser();
  if (!me) return new Response('Sign in first.', { status: 401 });
  const { id } = await params;
  const q = new URL(request.url).searchParams;
  const state = await getState();
  const site = (await allSites(state)).find((s) => s.id === q.get('site'));
  const seat = site ? seatOf(site, me, state) : 'none';
  const design = site && seat !== 'none' ? designsOf(site, seat).find((d) => d.id === q.get('design')) : undefined;
  if (!design || design.land.image?.id !== id) return new Response('Not found.', { status: 404 });
  const bytes = await readFile(id);
  if (!bytes) return new Response('Not found.', { status: 404 });
  return new Response(new Uint8Array(bytes), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' } });
}
