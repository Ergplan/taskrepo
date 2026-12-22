import { audit, repair } from '../../../lib/tidy';

export const maxDuration = 60;

// The data check, for private test versions only: it does not exist on the live site (any address of it), where
// admins use Repair these on the Clients page instead. Test versions sit behind Vercel's team sign-in. ?fix=1 repairs.
export async function GET(req: Request) {
  if (process.env.VERCEL_ENV === 'production') return new Response('Not here.', { status: 404 });
  const found = new URL(req.url).searchParams.get('fix') === '1' ? await repair() : await audit();
  return Response.json({ count: found.length, found });
}
