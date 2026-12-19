import { cut, rowsOf, today, addDays, type Cut, type Person, type Row, type Snap } from './hx';

// The agent on the Haldiram page: answers questions about the tasks by cutting the data with one tool.
// With OPENAI_API_KEY set it uses OpenAI (text through the Responses API, voice through the Realtime API);
// without it, a plain reading of the question still finds the matching tasks.

export const MODEL = process.env.OPENAI_MODEL || 'gpt-5.4-mini';
export const VOICE_MODEL = process.env.OPENAI_REALTIME_MODEL || 'gpt-realtime';
export const aiOn = () => !!process.env.OPENAI_API_KEY;

export const TOOL = {
  type: 'function' as const,
  name: 'find_tasks',
  description: 'Find tasks on the jouleWise × Haldiram tracker. All filters are optional and combine. Returns matching tasks with plant, category, status, owner, due date and next milestone.',
  parameters: {
    type: 'object',
    properties: {
      plant: { type: 'string', description: 'Plant name or part of it, for example A-11, B-2, Sector 155, Sandila, Bihar.' },
      category: { type: 'string', description: 'Category name or part of it, for example Heat, Solar, Battery, Power trading.' },
      status: { type: 'string', enum: ['open', 'Not started', 'In progress', 'On hold', 'Done'], description: '"open" means anything not done.' },
      with: { type: 'string', enum: ['jouleWise', 'Haldiram', 'Both'], description: 'Whose court the task is in.' },
      owner: { type: 'string', description: 'Owner name or part of it.' },
      overdue: { type: 'boolean', description: 'Only tasks whose key date (next milestone, else due date) has passed.' },
      dueFrom: { type: 'string', description: 'Key date on or after, YYYY-MM-DD.' },
      dueTo: { type: 'string', description: 'Key date on or before, YYYY-MM-DD.' },
      text: { type: 'string', description: 'Words that must appear in the task, its status notes or milestones.' },
    },
    additionalProperties: false,
  },
};

export function instructions(snap: Snap, people: Person[]) {
  return [
    'You help jouleWise and Haldiram teams track their shared energy projects (power trading, heat, solar, HT connection, ABT metering, battery and UPS) across Haldiram plants.',
    `Today is ${today()} (India).`,
    `Plants: ${snap.plants.map((p) => p.name).join(', ')}.`,
    `Categories: ${snap.cats.map((c) => c.name).join(', ')}.`,
    `People: ${people.filter((p) => p.active).map((p) => `${p.name} (${p.side})`).join(', ')}.`,
    'Always call find_tasks to answer questions about tasks, milestones, dates or owners; never guess. Call it more than once if a question needs several cuts.',
    'Answer briefly in plain words: lead with the count and the answer, then name the few most important tasks with their plant and date. The full table is shown to the user beside your answer, so do not list every row.',
    'If nothing matches, say so and suggest a broader cut.',
  ].join('\n');
}

const pick = (args: Record<string, unknown>): Cut => {
  const s = (k: string) => (typeof args[k] === 'string' && (args[k] as string).trim() ? (args[k] as string).trim().slice(0, 80) : undefined);
  const d = (k: string) => (s(k) && /^\d{4}-\d{2}-\d{2}$/.test(s(k)!) ? s(k) : undefined);
  return { plant: s('plant'), category: s('category'), status: s('status'), with: s('with'), owner: s('owner'), overdue: args.overdue === true, dueFrom: d('dueFrom'), dueTo: d('dueTo'), text: s('text') };
};
export function runTool(snap: Snap, people: Person[], args: Record<string, unknown>) {
  const filters = pick(args);
  const rows = rowsOf(snap, cut(snap, filters, people), people);
  return { filters, rows };
}
// What the model sees from a tool call: compact rows, capped, so long answers stay cheap.
export const forModel = (rows: Row[]) =>
  JSON.stringify({ count: rows.length, tasks: rows.slice(0, 60).map((r) => ({ plant: r.plant, category: r.category, task: r.task, status: r.status, with: r.with, owner: r.owner, due: r.due, next: r.nextMilestone, nextDue: r.nextMilestoneDue, milestones: r.milestonesDone, note: r.currentStatus.slice(0, 200) })) });

// Without OpenAI: read plant, category, status and date words straight from the question.
export function plainCut(q: string, snap: Snap, people: Person[]): Cut {
  const s = ` ${q.toLowerCase()} `;
  const flat = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const words = s.split(/[^a-z0-9-]+/).filter(Boolean);
  const plant = snap.plants.find((p) => words.some((w) => flat(w).length > 1 && (flat(p.name) === flat(w) || flat(p.name).replace('sector', '') === flat(w))) || s.includes(` ${p.name.toLowerCase()} `))?.name;
  const synonyms: [RegExp, string][] = [[/\b(ups|battery|batteries|lfp|lithium)\b/, 'battery'], [/\b(heat|thermal|png|heat pump)\b/, 'heat'], [/\b(solar|rooftop|roof top)\b/, 'solar'], [/\b(trading|iex|open access)\b/, 'trading'], [/\babt\b/, 'abt'], [/\bht\b/, 'ht connection'], [/\b(dashboard|training|report)/, 'reporting'], [/\b(company|business model)\b/, 'business']];
  const category = snap.cats.find((c) => s.includes(c.name.toLowerCase()))?.name ?? synonyms.find(([re]) => re.test(s))?.[1];
  const now = today();
  const c: Cut = { plant, category };
  if (/overdue|late|delayed|missed/.test(s)) c.overdue = true;
  if (/this week|next 7 days|coming week/.test(s)) Object.assign(c, { dueFrom: now, dueTo: addDays(now, 7) });
  else if (/next (two|2) weeks|fortnight/.test(s)) Object.assign(c, { dueFrom: now, dueTo: addDays(now, 14) });
  else if (/this month|next 30 days/.test(s)) Object.assign(c, { dueFrom: now, dueTo: addDays(now, 30) });
  if (/\b(done|completed|closed|finished)\b/.test(s)) c.status = 'Done';
  else if (/in progress|ongoing/.test(s)) c.status = 'In progress';
  else if (/on hold|stuck|blocked/.test(s)) c.status = 'On hold';
  else if (/\b(open|pending)\b/.test(s)) c.status = 'open';
  if (/(with|on|waiting (on|for)|pending (with|on)) haldiram|haldiram (to|has to|needs)/.test(s)) c.with = 'Haldiram';
  else if (/(with|on|waiting (on|for)|pending (with|on)) (joulewise|jw)|(joulewise|jw) (to|has to|needs)/.test(s)) c.with = 'jouleWise';
  const owner = people.find((p) => p.active && s.includes(p.name.toLowerCase().split(' ')[0]) && p.name.split(' ')[0].length > 2);
  if (owner) c.owner = owner.id;
  return c;
}
export function describe(c: Cut, people: Person[]) {
  const who = c.owner ? people.find((p) => p.id === c.owner)?.name ?? c.owner : '';
  return [c.status && `status ${c.status}`, c.plant && `plant ${c.plant}`, c.category && `category ${c.category}`, c.with && `with ${c.with}`, who && `owned by ${who}`, c.overdue && 'overdue', c.dueFrom && `due from ${c.dueFrom}`, c.dueTo && `due by ${c.dueTo}`, c.text && `mentioning "${c.text}"`].filter(Boolean).join(', ');
}

type Item = Record<string, unknown>;
// One text question through the Responses API, letting the model call find_tasks as often as it needs (up to four rounds).
export async function askOpenAI(q: string, history: { role: 'user' | 'assistant'; text: string }[], snap: Snap, people: Person[], userId: string) {
  const key = process.env.OPENAI_API_KEY!;
  let input: Item[] = [...history.slice(-8).map((h) => ({ role: h.role, content: h.text })), { role: 'user', content: q }];
  let last: Row[] = [];
  let cuts: Cut[] = [];
  let previous: string | undefined;
  for (let round = 0; round < 5; round++) {
    const res = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, instructions: instructions(snap, people), input, tools: [TOOL], previous_response_id: previous, safety_identifier: userId, store: true }),
      signal: AbortSignal.timeout(45000),
    });
    if (!res.ok) throw new Error(`OpenAI said ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const out = (await res.json()) as { id: string; output: Item[] };
    previous = out.id;
    const calls = out.output.filter((o) => o.type === 'function_call');
    if (!calls.length) {
      const text = out.output.filter((o) => o.type === 'message').flatMap((o) => (o.content as Item[]).filter((c) => c.type === 'output_text').map((c) => String(c.text))).join('\n').trim();
      return { answer: text || 'I could not form an answer.', rows: last, cuts };
    }
    input = calls.map((call) => {
      let args: Record<string, unknown> = {};
      try { args = JSON.parse(String(call.arguments ?? '{}')); } catch {}
      const { filters, rows } = runTool(snap, people, args);
      last = rows;
      cuts = [...cuts, filters];
      return { type: 'function_call_output', call_id: call.call_id, output: forModel(rows) };
    });
  }
  return { answer: 'That question needed too many steps. Try asking for one cut at a time.', rows: last, cuts };
}
