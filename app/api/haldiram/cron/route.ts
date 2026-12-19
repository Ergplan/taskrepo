import { sameText } from '../../../../lib/auth';
import { sql } from '../../../../lib/chat';
import { getState } from '../../../../lib/data';
import { addDays, dueLabel, hxMail, logSince, peopleOf, ready, snapshot, SYSTEM, today, type Person } from '../../../../lib/hx';
import { notify, type Mail } from '../../../../lib/mail';

// Every morning (08:00 India, set in vercel.json): due-date reminders to owners, and a digest of yesterday's changes
// and the week ahead to everyone on the Haldiram page. Each person gets each email at most once a day.
export const maxDuration = 60;
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return new Response('CRON_SECRET is not set.', { status: 503 });
  if (!sameText(request.headers.get('authorization') ?? '', `Bearer ${secret}`)) return new Response(null, { status: 401 });
  await ready();
  const day = today();
  const snap = await snapshot();
  const state = await getState();
  const people = peopleOf(state).filter((p) => p.active && p.user.mail !== false);
  const plant = (id: string) => snap.plants.find((p) => p.id === id)?.name ?? '';
  const open = snap.tasks.filter((t) => t.status !== 'done');
  const db = sql();
  const once = async (p: Person, kind: string) => (await db`insert into hx_mail ${db({ user_id: p.id, kind, day })} on conflict do nothing returning user_id`).length > 0;
  const mails: Mail[] = [];

  // Reminders: what this person owns that is due within two days or already late.
  const soon = addDays(day, 2);
  for (const p of people) {
    const lines: string[] = [];
    for (const t of open.filter((x) => x.ownerId === p.id)) {
      const ms = t.ms.filter((m) => !m.doneAt && m.due && m.due <= soon);
      for (const m of ms) lines.push(`${m.title} (milestone of "${t.title}", ${plant(t.plantId)}): ${dueLabel(m.due).text}`);
      if (t.due && t.due <= soon && !ms.length) lines.push(`${t.title} (${plant(t.plantId)}): ${dueLabel(t.due).text}`);
    }
    if (lines.length && (await once(p, 'remind'))) {
      mails.push(hxMail(p.user, SYSTEM, `Due soon: ${lines.length} ${lines.length === 1 ? 'item' : 'items'} on the Haldiram page`, 'These are yours and are due within two days or already late.', `${lines.length} ${lines.length === 1 ? 'item needs' : 'items need'} you`, '', { label: 'Due soon or late', text: lines.map((l) => `• ${l}`).join('\n') }));
    }
  }

  // Digest: what changed in the last day, what is late and what is due this week.
  const changes = (await logSince(Date.now() - 864e5)).filter((c) => c.byId); // the sheet import is not news
  const late = open.filter((t) => { const d = t.ms.find((m) => !m.doneAt)?.due || t.due; return d && d < day; });
  const week = open.filter((t) => { const d = t.ms.find((m) => !m.doneAt)?.due || t.due; return d && d >= day && d <= addDays(day, 7); });
  if (changes.length || late.length || week.length) {
    const name = (id: string) => (id ? peopleOf(state).find((p) => p.id === id)?.name ?? 'Someone' : 'Import');
    const title = (id: string) => snap.tasks.find((t) => t.id === id)?.title;
    const text = [
      changes.length ? `Changed yesterday:\n${changes.slice(-15).map((c) => `• ${name(c.byId)} ${c.what}${title(c.taskId) ? ` on "${title(c.taskId)}"` : ''}`).join('\n')}${changes.length > 15 ? `\n…and ${changes.length - 15} more` : ''}` : '',
      late.length ? `Late (${late.length}):\n${late.slice(0, 10).map((t) => `• ${t.title}, ${plant(t.plantId)}`).join('\n')}` : '',
      week.length ? `Due in the next 7 days (${week.length}):\n${week.slice(0, 10).map((t) => `• ${t.title}, ${plant(t.plantId)}: ${dueLabel(t.ms.find((m) => !m.doneAt)?.due || t.due).text}`).join('\n')}` : '',
    ].filter(Boolean).join('\n\n');
    // The digest goes to Haldiram's people, and to team members who are admins here or own or follow a task.
    const involved = new Set(snap.tasks.flatMap((t) => [t.ownerId, ...t.watchers]));
    for (const p of people.filter((x) => x.side === 'Haldiram' || x.admin || involved.has(x.id))) {
      if (await once(p, 'digest')) mails.push(hxMail(p.user, SYSTEM, `Haldiram tasks: ${changes.length} ${changes.length === 1 ? 'change' : 'changes'}, ${late.length} late, ${week.length} due this week`, 'Your morning summary of the jouleWise × Haldiram task page.', `${open.length} open tasks across ${snap.plants.length} plants`, '', { label: 'Summary', text }));
    }
  }
  notify(mails);
  return Response.json({ sent: mails.length });
}
