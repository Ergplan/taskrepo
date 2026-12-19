import { NONE, onTime, rated, shelfOf } from '../../lib/board';
import { chatOn, unreadDms } from '../../lib/chat';
import { originOf, personOf } from '../../lib/claude';
import { changeUsers, dueState, getState, shortDate, today, type State, type Task, type User } from '../../lib/data';
import * as ops from '../../lib/ops';

// jouleWise Tasks as an MCP server, so each person's Claude can read and update tasks as them.
// Streamable HTTP, answered as plain JSON with no session, which Claude supports.
export const dynamic = 'force-dynamic';

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];
type Rpc = { jsonrpc: '2.0'; id?: string | number | null; method: string; params?: Record<string, unknown> };

const str = { type: 'string' } as const;
const read = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const tools = [
  {
    name: 'whats_new',
    title: 'What changed since my last check',
    description: 'A short brief of what changed in jouleWise Tasks since you last asked: tasks given to you, your tasks closed, comments, ratings and shout-outs, unread messages, plus your tasks overdue or due in the next two days. It remembers when you checked, so the next call starts from there. Give "since" (YYYY-MM-DD or a number of hours) to look further back.',
    inputSchema: { type: 'object', properties: { since: str } },
    annotations: read,
  },
  {
    name: 'list_tasks',
    title: 'List tasks',
    description: 'List tasks in jouleWise Tasks. Scope "mine" (default) is open tasks assigned to you; also "assigned_by_me", "open" (whole team), "overdue", "closed". Filter by client, person (name or email) or search words.',
    inputSchema: { type: 'object', properties: { scope: { type: 'string', enum: ['mine', 'assigned_by_me', 'open', 'overdue', 'closed'] }, client: str, person: str, search: str, limit: { type: 'integer', minimum: 1, maximum: 50 } } },
    annotations: read,
  },
  { name: 'get_task', title: 'Get a task', description: 'Everything about one task: details, checklist, comments, closing update and rating.', inputSchema: { type: 'object', properties: { task_id: str }, required: ['task_id'] }, annotations: read },
  { name: 'list_clients', title: 'List clients', description: 'The client folders with their open and overdue counts.', inputSchema: { type: 'object', properties: {} }, annotations: read },
  { name: 'list_people', title: 'List people', description: 'Active teammates who can be given tasks, with their open task counts.', inputSchema: { type: 'object', properties: {} }, annotations: read },
  {
    name: 'create_task',
    title: 'Assign a task',
    description: 'Create a task and assign it. Assignee is a teammate name or email; leave it out to assign to yourself. Client must be an existing client (see list_clients). Due is YYYY-MM-DD. The assignee gets an email.',
    inputSchema: {
      type: 'object',
      properties: { title: str, assignee: str, details: str, due: str, priority: { type: 'string', enum: ['high', 'normal', 'low'] }, client: str, repeat: { type: 'string', enum: ['weekly', 'monthly'] }, steps: { type: 'array', items: str, maxItems: 30 } },
      required: ['title'],
    },
    annotations: write,
  },
  { name: 'start_task', title: 'Start a task', description: 'Mark an open task as in progress (or back to not started if it already is).', inputSchema: { type: 'object', properties: { task_id: str }, required: ['task_id'] }, annotations: write },
  { name: 'add_comment', title: 'Comment on a task', description: 'Post a comment on a task. The whole team can see it, and the assignee and assigner are emailed.', inputSchema: { type: 'object', properties: { task_id: str, text: str }, required: ['task_id', 'text'] }, annotations: write },
  { name: 'add_step', title: 'Add a checklist step', description: 'Add a step to a task checklist.', inputSchema: { type: 'object', properties: { task_id: str, text: str }, required: ['task_id', 'text'] }, annotations: write },
  { name: 'tick_step', title: 'Tick a checklist step', description: 'Mark a checklist step done, or not done if it already is. Give the step id or its exact text.', inputSchema: { type: 'object', properties: { task_id: str, step: str }, required: ['task_id', 'step'] }, annotations: write },
  { name: 'close_task', title: 'Close a task', description: 'Close a task with an update saying what was done. The assigner is emailed. Repeating tasks open their next one.', inputSchema: { type: 'object', properties: { task_id: str, update: str }, required: ['task_id', 'update'] }, annotations: { ...write, destructiveHint: false } },
];

function line(t: Task, nameOf: (id: string) => string) {
  const status = t.status === 'closed' ? `closed ${shortDate(t.closedAt)}${onTime(t) ? ' on time' : ' late'}` : `${t.startedAt ? 'in progress' : 'to do'}, ${dueState(t.due).label.toLowerCase()}`;
  const steps = t.checklist?.length ? `, ${t.checklist.filter((s) => s.done).length}/${t.checklist.length} steps` : '';
  return `- [${t.id}] ${t.title} (${t.project || 'no client'}; for ${nameOf(t.assigneeId)}, from ${nameOf(t.createdById)}; ${status}${t.priority !== 'normal' ? `, ${t.priority} priority` : ''}${steps})`;
}

function full(t: Task, nameOf: (id: string) => string) {
  const r = rated(t);
  return [
    `Task ${t.id}: ${t.title}`,
    `Client: ${t.project || 'none'}`,
    `Assigned to ${nameOf(t.assigneeId)} by ${nameOf(t.createdById)} on ${shortDate(t.createdAt)}`,
    `Status: ${t.status === 'closed' ? `closed ${shortDate(t.closedAt)} by ${nameOf(t.closedById)}` : t.startedAt ? 'in progress' : 'to do'}`,
    `Due: ${t.due ? `${t.due} (${dueState(t.due).label})` : 'no due date'}; priority ${t.priority}${t.repeat ? `; repeats ${t.repeat}` : ''}`,
    t.details && `Details: ${t.details}`,
    t.checklist?.length ? `Checklist:\n${t.checklist.map((s) => `  - [${s.done ? 'x' : ' '}] ${s.text} (step id ${s.id})`).join('\n')}` : 'Checklist: none',
    t.comments?.length ? `Comments:\n${t.comments.slice(-20).map((c) => `  - ${nameOf(c.byId)}, ${shortDate(c.at)}: ${c.text}`).join('\n')}` : 'Comments: none',
    t.update && `Closing update: ${t.update}`,
    r && `Rating: ${r.stars} of 5 from ${nameOf(r.byId)}${r.note ? ` ("${r.note}")` : ''}`,
    `Link: ${process.env.APP_URL ?? 'https://tasks.joulewise.tech'}/?task=${t.id}`,
  ].filter(Boolean).join('\n');
}

function personFrom(state: State, me: User, who: unknown) {
  const raw = String(who ?? '').trim().toLowerCase();
  if (!raw || raw === 'me' || raw === 'myself') return me;
  const active = state.users.filter((u) => u.active);
  const exact = active.find((u) => u.email === raw || u.name.toLowerCase() === raw);
  if (exact) return exact;
  const some = active.filter((u) => u.name.toLowerCase().includes(raw));
  if (some.length === 1) return some[0];
  throw new ops.Refused(some.length ? `"${who}" matches ${some.map((u) => u.name).join(', ')}. Say which one.` : `No active teammate called "${who}". Use list_people to see names.`);
}

function taskFrom(state: State, id: unknown) {
  const task = state.tasks.find((t) => t.id === String(id ?? '').trim());
  if (!task) throw new ops.Refused('No task with that id. Use list_tasks to find it.');
  return task;
}

async function call(me: User, name: string, args: Record<string, unknown>): Promise<string> {
  const state = await getState();
  const nameOf = (id: string) => (id === me.id ? 'you' : state.users.find((u) => u.id === id)?.name ?? 'someone');
  switch (name) {
    case 'list_tasks': {
      const scope = String(args.scope ?? 'mine');
      const limit = Math.min(50, Math.max(1, Number(args.limit) || 25));
      const client = String(args.client ?? '').trim().toLowerCase();
      const who = args.person ? personFrom(state, me, args.person) : null;
      const words = String(args.search ?? '').trim().toLowerCase();
      const now = today();
      const list = state.tasks
        .filter((t) =>
          scope === 'closed' ? t.status === 'closed'
          : t.status === 'open' && (scope === 'mine' ? t.assigneeId === me.id : scope === 'assigned_by_me' ? t.createdById === me.id : scope === 'overdue' ? !!t.due && t.due < now : true))
        .filter((t) => !client || t.project.toLowerCase() === client || (client === 'none' && !t.project))
        .filter((t) => !who || t.assigneeId === who.id)
        .filter((t) => !words || `${t.title} ${t.details} ${t.project}`.toLowerCase().includes(words))
        .sort(scope === 'closed' ? (a, b) => b.closedAt - a.closedAt : (a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
      if (!list.length) return 'No tasks match.';
      return `${list.length} task${list.length === 1 ? '' : 's'}${list.length > limit ? `, showing ${limit}` : ''}:\n${list.slice(0, limit).map((t) => line(t, nameOf)).join('\n')}`;
    }
    case 'whats_new': {
      const raw = String(args.since ?? '').trim();
      const hours = /^\d+(\.\d+)?$/.test(raw) ? Number(raw) : NaN;
      const asked = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? Date.parse(`${raw}T00:00:00+05:30`) : hours > 0 ? Date.now() - hours * 36e5 : NaN;
      // First check ever: the last 24 hours.
      const since = Number.isFinite(asked) ? asked : me.checkAt ?? Date.now() - 864e5;
      const events = ops.activityOf(state, me, 200).filter((e) => e.at > since);
      const unread = chatOn
        ? (await unreadDms(state, me).catch(() => [])).map((m) => ({ fromId: m.byId, text: m.body || `${m.files.length} file${m.files.length === 1 ? '' : 's'}` }))
        : state.messages.filter((m) => m.toId === me.id && !m.readAt);
      const now = today();
      const soon = new Date(Date.now() + 2 * 864e5 + 5.5 * 36e5).toISOString().slice(0, 10);
      const mine = state.tasks.filter((t) => t.status === 'open' && t.assigneeId === me.id && t.due && t.due <= soon).sort((a, b) => a.due.localeCompare(b.due));
      const teamClosed = state.tasks.filter((t) => t.status === 'closed' && t.closedAt > since).length;
      const stamp = Date.now();
      await changeUsers((users) => {
        const u = users.find((x) => x.id === me.id);
        if (u) u.checkAt = stamp;
      });
      const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(since));
      const parts = [
        `Since ${when}:`,
        events.length ? `Changes for you (${events.length}):\n${events.slice(0, 30).map((e) => `- ${nameOf(e.byId)} ${e.text} [${e.taskId}] ${e.title}`).join('\n')}` : 'No changes for you.',
        unread.length ? `Unread messages (${unread.length}):\n${unread.slice(-10).map((m) => `- from ${nameOf(m.fromId)}: ${m.text.length > 140 ? `${m.text.slice(0, 139)}…` : m.text}`).join('\n')}` : 'No unread messages.',
        mine.length ? `Your tasks overdue or due within two days:\n${mine.map((t) => line(t, nameOf)).join('\n')}` : 'Nothing of yours is overdue or due in the next two days.',
        `Whole team: ${teamClosed} task${teamClosed === 1 ? '' : 's'} closed in this time, ${state.tasks.filter((t) => t.status === 'open' && t.due && t.due < now).length} overdue now.`,
      ];
      return parts.join('\n\n');
    }
    case 'get_task':
      return full(taskFrom(state, args.task_id), nameOf);
    case 'list_clients':
      return shelfOf(state).filter((f) => f.key && f.key !== NONE).map((f) => `- ${f.name}: ${f.open} open, ${f.late} overdue${f.party ? ' (celebration folder)' : ''}`).join('\n') || 'No clients yet.';
    case 'list_people':
      return state.users.filter((u) => u.active).map((u) => `- ${u.name} <${u.email}>${u.role === 'admin' ? ', admin' : ''}: ${state.tasks.filter((t) => t.status === 'open' && t.assigneeId === u.id).length} open`).join('\n');
    case 'create_task': {
      const assignee = personFrom(state, me, args.assignee);
      const fields = ops.checkFields({ ...args, assigneeId: assignee.id, project: args.client ?? '' }, state);
      if (args.due && !fields.due) throw new ops.Refused('Give the due date as YYYY-MM-DD.');
      const task = await ops.createTask(me, fields, Array.isArray(args.steps) ? args.steps.map(String) : []);
      return `Assigned to ${assignee.id === me.id ? 'you' : assignee.name}.\n${full(task, nameOf)}`;
    }
    case 'start_task': {
      const task = taskFrom(state, args.task_id);
      await ops.startTask(me, task.id);
      return task.startedAt ? `"${task.title}" is back to not started.` : `"${task.title}" is now in progress.`;
    }
    case 'add_comment': {
      const task = taskFrom(state, args.task_id);
      await ops.addComment(me, task.id, String(args.text ?? ''));
      return `Comment posted on "${task.title}".`;
    }
    case 'add_step': {
      const task = taskFrom(state, args.task_id);
      await ops.changeStep(me, task.id, 'add', String(args.text ?? ''));
      return `Step added to "${task.title}".`;
    }
    case 'tick_step': {
      const task = taskFrom(state, args.task_id);
      const wanted = String(args.step ?? '').trim();
      const step = (task.checklist ?? []).find((s) => s.id === wanted || s.text.toLowerCase() === wanted.toLowerCase());
      if (!step) throw new ops.Refused('No step like that on this task. Use get_task to see the steps.');
      await ops.changeStep(me, task.id, 'toggle', step.id);
      return `"${step.text}" is now ${step.done ? 'not done' : 'done'}.`;
    }
    case 'close_task': {
      const task = taskFrom(state, args.task_id);
      const { next } = await ops.closeTask(me, task.id, String(args.update ?? ''));
      return `Closed "${task.title}".${next ? ` It repeats: the next one is open, due ${next.due}.` : ''}`;
    }
    default:
      throw new ops.Refused(`Unknown tool ${name}.`);
  }
}

const reply = (id: Rpc['id'], result: unknown) => Response.json({ jsonrpc: '2.0', id: id ?? null, result });
const fail = (id: Rpc['id'], code: number, message: string, status = 200) => Response.json({ jsonrpc: '2.0', id: id ?? null, error: { code, message } }, { status });

export async function POST(request: Request) {
  const me = await personOf(request);
  if (!me) {
    return new Response(JSON.stringify({ error: 'invalid_token', error_description: 'Connect your Claude to jouleWise Tasks first.' }), {
      status: 401,
      headers: { 'content-type': 'application/json', 'www-authenticate': `Bearer resource_metadata="${originOf(request)}/.well-known/oauth-protected-resource/mcp"` },
    });
  }
  let msg: Rpc;
  try {
    msg = await request.json();
  } catch {
    return fail(null, -32700, 'Parse error', 400);
  }
  if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.method !== 'string') return fail(null, -32600, 'Invalid request', 400);
  if (msg.id === undefined) return new Response(null, { status: 202 }); // a notification needs no answer
  switch (msg.method) {
    case 'initialize': {
      const asked = String(msg.params?.protocolVersion ?? '');
      return reply(msg.id, {
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[1],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'jouleWise Tasks', version: '1.0.0' },
        instructions: `You are connected to jouleWise Tasks as ${me.name}. Use whats_new for a short brief of what changed since they last checked, list_tasks to see their tasks, get_task for detail, and the other tools to act as them. Dates are in India time; today is ${today()}.`,
      });
    }
    case 'ping':
      return reply(msg.id, {});
    case 'tools/list':
      return reply(msg.id, { tools });
    case 'tools/call': {
      const name = String(msg.params?.name ?? '');
      if (!tools.some((t) => t.name === name)) return fail(msg.id, -32602, `Unknown tool ${name}`);
      try {
        const text = await call(me, name, (msg.params?.arguments as Record<string, unknown>) ?? {});
        return reply(msg.id, { content: [{ type: 'text', text }], isError: false });
      } catch (e) {
        if (e instanceof ops.Refused) return reply(msg.id, { content: [{ type: 'text', text: e.message }], isError: true });
        throw e;
      }
    }
    default:
      return fail(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}

export function GET() {
  return new Response('jouleWise Tasks MCP server. Use POST.', { status: 405, headers: { allow: 'POST' } });
}
