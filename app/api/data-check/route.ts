import { change } from '../../../lib/data';
import { clientNames } from '../../../lib/ops';
import { audit, repair } from '../../../lib/tidy';

export const maxDuration = 60;

// The data check, for private test versions only: it does not exist on the live site (any address of it), where
// admins use Repair these on the Clients page instead. Test versions sit behind Vercel's team sign-in. ?fix=1 repairs;
// ?task=<id>&client=<name> files one task under an existing client.
export async function GET(req: Request) {
  if (process.env.VERCEL_ENV === 'production') return new Response('Not here.', { status: 404 });
  const url = new URL(req.url);
  const task = url.searchParams.get('task'), client = url.searchParams.get('client');
  if (task && client) {
    return Response.json(await change((state) => {
      const t = state.tasks.find((x) => x.id === task);
      const name = clientNames(state).find((n) => n === client);
      if (!t || !name) return { ok: false, error: !t ? 'No such task.' : 'No such client.' };
      const before = t.project;
      t.project = name;
      return { ok: true, title: t.title, before, now: name, open: state.tasks.filter((x) => x.project === name && x.status === 'open').length };
    }));
  }
  const found = url.searchParams.get('fix') === '1' ? await repair() : await audit();
  return Response.json({ count: found.length, found });
}
