import { currentUser } from '../../../lib/auth';
import { dayOf, NONE, onTime, rated } from '../../../lib/board';
import { getState } from '../../../lib/data';

// The tasks as a spreadsheet file, for signed-in people. Follows the folder, person and search filters of the page.
const cell = (value: unknown) => {
  let s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // keeps spreadsheet apps from treating text as a formula
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function GET(request: Request) {
  const me = await currentUser();
  if (!me) return new Response('Sign in first.', { status: 401 });
  const params = new URL(request.url).searchParams;
  const project = params.get('project') ?? '';
  const person = params.get('person') ?? '';
  const q = (params.get('q') ?? '').toLowerCase();
  const { users, tasks } = await getState();
  const name = (id: string) => users.find((u) => u.id === id)?.name ?? '';
  const rows = tasks
    .filter((t) => !project || (project === NONE ? !t.project : t.project === project))
    .filter((t) => !person || t.assigneeId === person)
    .filter((t) => !q || `${t.title} ${t.details} ${t.project}`.toLowerCase().includes(q))
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((t) => [
      t.title, t.project, name(t.assigneeId), name(t.createdById), t.priority, t.due,
      t.status === 'open' ? (t.startedAt ? 'In progress' : 'To do') : 'Closed',
      dayOf(t.createdAt), t.status === 'closed' ? dayOf(t.closedAt) : '', t.status === 'closed' ? (onTime(t) ? 'Yes' : 'No') : '',
      rated(t)?.stars ?? '', (t.checklist ?? []).filter((s) => s.done).length + '/' + (t.checklist ?? []).length, t.update, t.details,
    ]);
  const head = ['Task', 'Client', 'Assigned to', 'Assigned by', 'Priority', 'Due', 'Status', 'Created', 'Closed', 'On time', 'Stars', 'Steps done', 'Closing update', 'Details'];
  const csv = '\uFEFF' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
  return new Response(csv, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="joulewise-tasks-${dayOf(Date.now())}.csv"`,
      'cache-control': 'no-store',
    },
  });
}
