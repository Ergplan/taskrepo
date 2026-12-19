import { getState } from '../../../../lib/data';
import { cut, hxMeOrNull, peopleOf, rowsOf, snapshot, today, type Cut } from '../../../../lib/hx';
import { csv, json, printPage, xlsx } from '../../../../lib/hx-export';

// Downloads the tasks in view (the page's filters, or the ids an agent answer found) as CSV, Excel, JSON or a print page.
export async function GET(request: Request) {
  const me = await hxMeOrNull();
  if (!me) return new Response('Sign in first.', { status: 401 });
  const q = new URL(request.url).searchParams;
  const p = (k: string) => q.get(k)?.slice(0, 80) || undefined;
  const c: Cut = { plant: p('plant'), category: p('cat'), status: p('status'), with: p('with'), owner: p('owner'), text: p('q'), overdue: q.get('overdue') === '1', includeDone: true, ids: q.get('ids')?.split(',').filter((x) => /^[0-9a-f]{16}$/.test(x)).slice(0, 500) };
  const snap = await snapshot();
  const people = peopleOf(await getState());
  const rows = rowsOf(snap, cut(snap, c, people), people);
  const name = `haldiram-tasks-${today()}`;
  const format = q.get('format') ?? 'csv';
  const file = (body: BodyInit, type: string, ext: string) =>
    new Response(body, { headers: { 'content-type': type, 'content-disposition': `attachment; filename="${name}.${ext}"`, 'cache-control': 'no-store' } });
  if (format === 'xlsx') return file(new Uint8Array(xlsx(rows)), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx');
  if (format === 'json') return file(json(rows), 'application/json; charset=utf-8', 'json');
  if (format === 'pdf') {
    return new Response(printPage(rows, 'jouleWise × Haldiram tasks', `${rows.length} tasks, exported ${today()} by ${me.user.name}`), {
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'" },
    });
  }
  return file(csv(rows), 'text/csv; charset=utf-8', 'csv');
}
