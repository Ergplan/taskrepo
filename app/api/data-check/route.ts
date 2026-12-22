import { getState } from '../../../lib/data';
import { audit, repair } from '../../../lib/tidy';

export const maxDuration = 60;

// The data check, for a deployment's own *.vercel.app address only (Vercel keeps those behind the team's sign-in);
// on tasks.joulewise.tech it does not exist, and admins use Repair these on the Clients page. ?fix=1 repairs.
// ?q=words also lists matching tasks with their exact client text, and ?folder=name the folders by that name.
export async function GET(req: Request) {
  const url = new URL(req.url);
  if (!url.hostname.endsWith('.vercel.app') && process.env.VERCEL_ENV) return new Response('Not here.', { status: 404 });
  const q = (url.searchParams.get('q') ?? '').toLowerCase();
  const folder = (url.searchParams.get('folder') ?? '').toLowerCase();
  if (q || folder) {
    const s = await getState();
    const who = (id: string) => s.users.find((u) => u.id === id)?.name ?? '(gone)';
    return Response.json({
      tasks: q ? s.tasks.filter((t) => t.title.toLowerCase().includes(q)).map((t) => ({ id: t.id, title: t.title, project: JSON.stringify(t.project), for: who(t.assigneeId), by: who(t.createdById), status: t.status, created: new Date(t.createdAt).toISOString() })) : [],
      folders: folder ? s.folders.filter((f) => f.name.toLowerCase().includes(folder)).map((f) => ({ name: JSON.stringify(f.name), byId: f.byId ? who(f.byId) : '(made by the app)', logo: !!f.logo, madeLogo: !!f.madeLogo, open: s.tasks.filter((t) => t.project === f.name && t.status === 'open').length, closed: s.tasks.filter((t) => t.project === f.name && t.status === 'closed').length })) : [],
    });
  }
  const found = url.searchParams.get('fix') === '1' ? await repair() : await audit();
  return Response.json({ count: found.length, found });
}
