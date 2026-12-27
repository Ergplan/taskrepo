import { getState, today, type State, type User } from './data';
import { notify } from './mail';
import { siteMail, taskFacts, taskPath } from './site-mail';
import * as ps from './sites';

// Projects in the Claude connector: what a person's projects look like, and the everyday task work on them.
// Every tool goes through the same rules as the pages (lib/sites.ts), so Claude can see and do only what this person can.

const str = { type: 'string' } as const;
const read = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
const project = { type: 'string', description: 'The project\'s name, as list_projects gives it.' } as const;
const task = { type: 'string', description: 'The task\'s id from get_project, or its exact title.' } as const;

export const siteTools = [
  { name: 'list_projects', title: 'Projects', description: 'The projects this person is on: lead, how far the plan is, open and late items, and the next key date. Admins see every project.', inputSchema: { type: 'object', properties: {} }, annotations: read },
  { name: 'get_project', title: 'A project', description: 'One project in full: its people, work streams and activities with dates, owner, progress and slippage against the baseline, key dates, and its open tasks with their ids.', inputSchema: { type: 'object', properties: { project }, required: ['project'] }, annotations: read },
  { name: 'add_project_task', title: 'Add a project task', description: 'Give someone on the project a task. belongs_to is the work stream\'s number or name, or an activity\'s title. The person must be on the project. They are told by email.', inputSchema: { type: 'object', properties: { project, title: str, assignee: { type: 'string', description: 'The person\'s name. "me" for the person themselves.' }, belongs_to: str, due: { type: 'string', description: 'YYYY-MM-DD, optional.' }, priority: { type: 'string', enum: ['high', 'normal', 'low'] }, details: str }, required: ['project', 'title', 'assignee', 'belongs_to'] }, annotations: write },
  { name: 'close_project_task', title: 'Close a project task', description: 'Close a task on a project with an update saying what was done. Only the person doing it, the person who gave it, the lead or an admin can. Ask the person for the update; do not invent one.', inputSchema: { type: 'object', properties: { project, task, update: str }, required: ['project', 'task', 'update'] }, annotations: write },
  { name: 'comment_project_task', title: 'Comment on a project task', description: 'Add a comment to a task on a project. The people on the task are told by email.', inputSchema: { type: 'object', properties: { project, task, text: str }, required: ['project', 'task', 'text'] }, annotations: write },
  { name: 'report_activity_progress', title: 'Report progress on an activity', description: 'Set how far an activity of the plan is, 0 to 100 percent, with a note. Only the activity\'s owner, the lead or an admin can. Dates and owners are changed in the app.', inputSchema: { type: 'object', properties: { project, activity: { type: 'string', description: 'The activity\'s title, or its start.' }, percent: { type: 'number' }, note: str }, required: ['project', 'activity', 'percent'] }, annotations: write },
] as const;

const lc = (s: unknown) => String(s ?? '').trim().toLowerCase();
async function open(me: User, state: State, name: unknown) {
  const mine = await ps.sitesFor(me, state);
  const site = mine.find((s) => lc(s.name) === lc(name) || s.slug === lc(name)) ?? (mine.filter((s) => lc(s.name).includes(lc(name)) && lc(name).length >= 3).length === 1 ? mine.find((s) => lc(s.name).includes(lc(name))) : undefined);
  if (!site) throw new ps.Refused(mine.length ? `No project called "${String(name ?? '')}" is open to this person. Their projects: ${mine.map((s) => s.name).join(', ')}.` : 'This person is not on any project.');
  return { site, seat: ps.seatOf(site, me, state) };
}
function taskOf(site: ps.Site, key: unknown) {
  const hits = site.tasks.filter((t) => t.id === String(key) || lc(t.title) === lc(key));
  if (hits.length !== 1) throw new ps.Refused(hits.length ? 'More than one task has that title. Use the task id from get_project.' : `No task "${String(key ?? '')}" on ${site.name}. Use get_project to see its tasks.`);
  return hits[0];
}
const d = (iso: string) => ps.longDate(iso) || 'no date';

function show(site: ps.Site, seat: ps.Seat, state: State, me: User) {
  const day = today(), sum = ps.summary(site, day);
  const name = (id: string) => [...state.users, ...state.staff].find((u) => u.id === id)?.name ?? (id ? 'someone' : 'nobody yet');
  const crew = ps.crew(site, state);
  const out = [
    `${site.name}${site.place ? `, ${site.place}` : ''}. ${site.about}`,
    `Runs ${d(site.start)}${site.end ? ` to ${d(site.end)}` : ' onwards'}. Lead: ${name(site.leadId)}. Team: ${crew.filter((u) => u.id !== site.leadId).map((u) => u.name).join(', ') || 'no members yet'}. This person is here as ${seat}.`,
    `Plan ${sum.percent}% done, ${sum.done} of ${sum.acts} activities done, ${sum.open} open tasks, ${sum.lateActs.length} late activities, ${sum.lateTasks.length} late tasks, ${sum.missedDates.length} missed key dates.${site.baseAt ? '' : ' No baseline set yet.'}`,
    '', 'Work streams and activities:',
  ];
  for (const s of site.streams) {
    out.push(`${s.no}. ${s.title}${s.part ? ` (part ${s.part})` : ''}`);
    for (const a of site.acts.filter((x) => x.streamId === s.id)) {
      const slip = ps.slipOf(a), clash = ps.clashOf(site, a);
      out.push(`   - ${a.title}: ${a.start ? `${d(a.start)} to ${d(a.end)}` : 'no dates yet'}, ${name(a.ownerId)}, ${ps.progressOf(site, a)}%, ${ps.ACT_LABEL[ps.actState(site, a, day)].toLowerCase()}${slip ? `, ${slip > 0 ? `slipped ${slip} days` : `${-slip} days ahead of baseline`}` : ''}${clash ? `, planned to start before "${clash.title}" ends` : ''}`);
    }
  }
  out.push('', 'Key dates:', ...(site.dates.length ? [...site.dates].sort((a, b) => a.date.localeCompare(b.date)).map((k) => `   - ${d(k.date)}: ${k.title} (${k.doneAt ? 'met' : k.date < day ? 'missed' : 'coming'})`) : ['   none']));
  const openTasks = site.tasks.filter((t) => t.status === 'open').sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
  out.push('', `Open tasks (${openTasks.length}):`, ...(openTasks.length ? openTasks.map((t) => `   - [${t.id}] ${t.title}: for ${t.assigneeId === me.id ? 'this person' : name(t.assigneeId)}, ${t.due ? `due ${d(t.due)}${t.due < day ? ' (late)' : ''}` : 'no due date'}${t.priority === 'high' ? ', high priority' : ''}, ${site.streams.find((s) => s.id === t.streamId)?.title ?? ''}${t.comments.length ? `, ${t.comments.length} comments` : ''}`) : ['   none']));
  return out.join('\n');
}

export async function callSite(me: User, name: string, args: Record<string, unknown>): Promise<string> {
  const state = await getState();
  const day = today();
  if (name === 'list_projects') {
    const mine = await ps.sitesFor(me, state);
    if (!mine.length) return 'This person is not on any project yet. A project lead or an admin adds them.';
    return mine.map((s) => {
      const sum = ps.summary(s, day);
      return `${s.name}: lead ${state.users.find((u) => u.id === s.leadId)?.name ?? 'not chosen'}, plan ${sum.percent}% done, ${sum.open} open tasks (${s.tasks.filter((t) => t.status === 'open' && t.assigneeId === me.id).length} theirs), ${sum.lateActs.length + sum.lateTasks.length + sum.missedDates.length} late items, ${sum.next ? `next key date ${d(sum.next.date)}: ${sum.next.title}` : 'no key date ahead'}.`;
    }).join('\n');
  }
  const { site, seat } = await open(me, state, args.project);
  switch (name) {
    case 'get_project':
      return show(site, seat, state, me);
    case 'add_project_task': {
      const who = lc(args.assignee) === 'me' ? me : ps.crew(site, state).find((u) => lc(u.name) === lc(args.assignee)) ?? (() => { const near = ps.crew(site, state).filter((u) => lc(u.name).split(/\s+/).includes(lc(args.assignee))); return near.length === 1 ? near[0] : undefined; })();
      if (!who) throw new ps.Refused(`"${String(args.assignee ?? '')}" is not on ${site.name}. Its people: ${ps.crew(site, state).map((u) => u.name).join(', ') || 'none yet'}.`);
      const key = lc(args.belongs_to);
      const act = site.acts.find((a) => lc(a.title) === key) ?? (site.acts.filter((a) => key.length >= 6 && lc(a.title).startsWith(key)).length === 1 ? site.acts.find((a) => lc(a.title).startsWith(key)) : undefined);
      const stream = act ? undefined : site.streams.find((s) => String(s.no) === key || lc(s.title) === key);
      if (!act && !stream) throw new ps.Refused(`"${String(args.belongs_to ?? '')}" is not a work stream or activity of ${site.name}. Use get_project to see them.`);
      const { out } = await ps.addTask(site.id, me, state, { title: args.title, details: args.details ?? '', assigneeId: who.id, actId: act?.id ?? '', streamId: stream?.id ?? '', priority: args.priority ?? 'normal', due: args.due ?? '' });
      notify(siteMail(who, me, site, `${me.name} gave you a task on ${site.name}: ${out.title}`, `${me.name} gave you a task on the ${site.name} project.`, out.title, { path: taskPath(out), facts: taskFacts(site, out), note: out.details ? { label: 'Details', text: out.details } : undefined, button: 'Open the task' }));
      return `Added to ${site.name} for ${who.name}: "${out.title}" [${out.id}]${out.due ? `, due ${d(out.due)}` : ''}.`;
    }
    case 'close_project_task': {
      const { out } = await ps.closeTask(site.id, me, state, taskOf(site, args.task).id, String(args.update ?? ''));
      notify([...new Set([out.createdById, site.leadId, out.assigneeId])].filter((x) => x && x !== me.id).flatMap((x) => siteMail(state.users.find((u) => u.id === x), me, site, `${me.name} closed a task on ${site.name}: ${out.title}`, `${me.name} closed this task on the ${site.name} project.`, out.title, { path: taskPath(out), note: { label: 'Update', text: out.update }, button: 'Open the task' })));
      return `Closed "${out.title}" on ${site.name}.`;
    }
    case 'comment_project_task': {
      const { out } = await ps.commentTask(site.id, me, state, taskOf(site, args.task).id, String(args.text ?? ''));
      const t = out.task;
      const tell = [...new Set([t.assigneeId, t.createdById, site.leadId, ...t.comments.map((c) => c.byId)])].filter((x) => x && x !== me.id);
      notify([...state.users, ...state.staff].filter((u) => tell.includes(u.id) && ps.seatOf(site, u, state) !== 'none').flatMap((u) => siteMail(u, me, site, `${me.name} commented on ${site.name}: ${t.title}`, `${me.name} commented on a task on the ${site.name} project.`, t.title, { path: taskPath(t), note: { label: 'Comment', text: out.comment.text }, button: 'Open the task' })));
      return `Comment added to "${t.title}" on ${site.name}.`;
    }
    case 'report_activity_progress': {
      const key = lc(args.activity);
      const hits = site.acts.filter((a) => lc(a.title) === key || (key.length >= 6 && lc(a.title).startsWith(key)));
      if (hits.length !== 1) throw new ps.Refused(hits.length ? 'More than one activity starts that way. Give its full title.' : `No activity "${String(args.activity ?? '')}" on ${site.name}. Use get_project to see them.`);
      const a = hits[0];
      const { out } = await ps.saveAct(site.id, me, state, { id: a.id, title: a.title, streamId: a.streamId, ownerId: a.ownerId, start: a.start, end: a.end, afterId: a.afterId ?? '', progress: args.percent, note: args.note ?? a.note });
      return `${out.title} on ${site.name} is now at ${ps.progressOf(site, out)}%.`;
    }
    default:
      throw new ps.Refused(`Unknown tool ${name}`);
  }
}
