import { audit, repair } from '../../../lib/tidy';

export const maxDuration = 60;

// The data check, for a deployment's own *.vercel.app address only (Vercel keeps those behind the team's sign-in);
// on tasks.joulewise.tech it does not exist, and admins use Repair these on the Clients page. ?fix=1 repairs.
export async function GET(req: Request) {
  const url = new URL(req.url);
  if (!url.hostname.endsWith('.vercel.app') && process.env.VERCEL_ENV) return new Response('Not here.', { status: 404 });
  const found = url.searchParams.get('fix') === '1' ? await repair() : await audit();
  return Response.json({ count: found.length, found });
}
