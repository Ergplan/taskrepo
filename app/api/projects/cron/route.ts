import { sameText } from '../../../../lib/auth';
import { getState, today, type User } from '../../../../lib/data';
import { notify, type Mail } from '../../../../lib/mail';
import { siteMail } from '../../../../lib/site-mail';
import { allSites, crew, dayNo, dayOf, longDate, markReminded, progressOf, type Site } from '../../../../lib/sites';

// Every morning (08:05 India, set in vercel.json): each person on a project gets one email listing what is theirs and
// late or due within two days, and the lead also gets the key dates of the coming week. Nothing is sent when there is
// nothing to say, and nobody gets it twice in a day.
export const maxDuration = 60;
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return new Response('CRON_SECRET is not set.', { status: 503 });
  if (!sameText(request.headers.get('authorization') ?? '', `Bearer ${secret}`)) return new Response(null, { status: 401 });
  const state = await getState();
  const day = today(), soon = dayOf(dayNo(day) + 2), week = dayOf(dayNo(day) + 7);
  const system: User = { id: 'projects-system', name: 'jouleWise Tasks', email: 'tasks@joulewise.tech', role: 'member', active: true, pass: null, sv: 0, invite: null, inviteExp: 0, fails: 0, lockUntil: 0, createdAt: 0 };
  const mails: Mail[] = [];
  const sent: { site: string; users: string[] }[] = [];
  for (const site of await allSites(state)) {
    const users: string[] = [];
    for (const u of crew(site, state)) {
      if (!u.active || u.mail === false || site.reminded?.[u.id] === day) continue;
      const lines = linesFor(site, u.id, day, soon, u.id === site.leadId ? week : '');
      if (!lines.length) continue;
      users.push(u.id);
      mails.push(...siteMail(u, system, site, `${site.name}: ${lines.length} ${lines.length === 1 ? 'item needs' : 'items need'} you`, `What is yours on the ${site.name} project and late or due within two days${u.id === site.leadId ? ', and the key dates of the coming week' : ''}.`, site.name, { note: { label: 'Today', text: lines.join('\n') } }));
    }
    if (users.length) sent.push({ site: site.id, users });
  }
  for (const s of sent) await markReminded(s.site, s.users, day);
  notify(mails);
  return Response.json({ ok: true, day, emails: mails.length });
}
function linesFor(site: Site, userId: string, day: string, soon: string, week: string) {
  const when = (d: string) => (d < day ? `was due ${longDate(d)}` : d === day ? 'due today' : `due ${longDate(d)}`);
  const lines = site.tasks.filter((t) => t.status === 'open' && t.assigneeId === userId && t.due && t.due <= soon).map((t) => `Task: ${t.title}, ${when(t.due)}`);
  lines.push(...site.acts.filter((a) => a.ownerId === userId && a.end && a.end <= soon && progressOf(site, a) < 100).map((a) => `Activity: ${a.title}, ${when(a.end)}, ${progressOf(site, a)}% done`));
  if (week) lines.push(...site.dates.filter((k) => !k.doneAt && k.date <= week).map((k) => `Key date: ${k.title}, ${k.date < day ? `missed on ${longDate(k.date)}` : longDate(k.date)}`));
  return lines;
}
