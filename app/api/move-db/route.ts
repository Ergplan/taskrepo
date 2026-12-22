import { moveTables } from '../../../lib/move';

export const maxDuration = 300;

// Copies the app's tables from the shared database in Washington to the app's own one in Singapore. It answers only on
// a deployment's own *.vercel.app address, which Vercel keeps behind the team's sign-in; on tasks.joulewise.tech
// it does not exist. Removed again once the app has switched to the new database.
export async function GET(req: Request) {
  const host = new URL(req.url).hostname;
  if (!host.endsWith('.vercel.app') && process.env.VERCEL_ENV) return new Response('Not here.', { status: 404 });
  try {
    const from = process.env.DATABASE_URL || process.env.POSTGRES_URL || '', to = process.env.TASKS_DATABASE_URL ?? '';
    if (!from || !to || from === to) return Response.json({ ok: false, error: 'Both databases must be connected and different.', old: !!from, new: !!to }, { status: 500 });
    const report = await moveTables(from, to);
    const same = report.every((r) => r.old === r.copied);
    return Response.json({ ok: same, tables: report.length, rows: report.reduce((n, r) => n + r.copied, 0), report });
  } catch (e) {
    return Response.json({ ok: false, error: String(e instanceof Error ? e.message : e).slice(0, 300) }, { status: 500 });
  }
}
