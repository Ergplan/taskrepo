// A stand-in for the Claude Messages API, for local tests only (never the real API, no real key).
// It checks each request the way the real API would (headers, roles taking turns, every tool call answered,
// tool definitions well formed) and answers from a small script keyed on the conversation, logging every request.
import { createServer } from 'node:http';
import { appendFileSync, writeFileSync } from 'node:fs';

const LOG = process.env.MOCK_LOG ?? '/tmp/mockclaude.jsonl';
writeFileSync(LOG, '');
let n = 0;
const id = (p) => `${p}_${(++n).toString().padStart(6, '0')}`;
const text = (t) => ({ type: 'text', text: t });
const use = (name, input) => ({ type: 'tool_use', id: id('toolu'), name, input });
const reply = (content, stop = content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn') => ({ id: id('msg'), type: 'message', role: 'assistant', model: 'mock', content, stop_reason: stop, usage: { input_tokens: 100, output_tokens: 20 } });

function check(req, body) {
  if (req.headers['x-api-key'] !== 'test-key-local') return [401, 'bad key'];
  if (req.headers['anthropic-version'] !== '2023-06-01') return [400, 'bad version'];
  if (!body.model || !body.max_tokens) return [400, 'model and max_tokens required'];
  for (const t of body.tools ?? []) if (!t.name || !t.input_schema || t.input_schema.type !== 'object') return [400, `bad tool ${t.name}`];
  const msgs = body.messages ?? [];
  if (!msgs.length || msgs[0].role !== 'user') return [400, 'first message must be user'];
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    if (i && msgs[i - 1].role === m.role) return [400, `roles must alternate at ${i}`];
    if (!Array.isArray(m.content) || !m.content.length) return [400, `empty content at ${i}`];
    const calls = m.role === 'assistant' ? m.content.filter((b) => b.type === 'tool_use').map((b) => b.id) : [];
    if (calls.length) {
      const next = msgs[i + 1];
      if (!next) return [400, 'tool_use without tool_result'];
      const results = next.content.filter((b) => b.type === 'tool_result');
      const firstNon = next.content.findIndex((b) => b.type !== 'tool_result');
      if (firstNon !== -1 && firstNon < results.length) return [400, 'tool_result blocks must come first'];
      for (const c of calls) if (!results.some((r) => r.tool_use_id === c)) return [400, `tool_use ${c} has no tool_result`];
    }
    for (const b of m.content) {
      if (b.type === 'document' && !(b.source?.type === 'base64' && b.source.media_type === 'application/pdf' && b.source.data)) return [400, 'bad document'];
      if (b.type === 'image' && !(b.source?.type === 'base64' && /^image\//.test(b.source.media_type) && b.source.data)) return [400, 'bad image'];
      if (!['text', 'image', 'document', 'tool_use', 'tool_result'].includes(b.type)) return [400, `unknown block ${b.type}`];
    }
  }
  return null;
}

const all = (m) => m.content.map((b) => (b.type === 'text' ? b.text : b.type === 'tool_result' ? `[result] ${typeof b.content === 'string' ? b.content : JSON.stringify(b.content)}` : b.type === 'tool_use' ? `[use ${b.name}]` : `[${b.type}]`)).join('\n');

function script(body) {
  const sys = (body.system ?? []).map((x) => x.text).join('');
  if (/BOARD-SUGGEST/.test(sys)) { // a team board asking for suggestions on one master task
    const u = all(body.messages[0]);
    const title = /Master task: ([^\n]+)/.exec(u)?.[1] ?? '?';
    if (/answer in prose/i.test(u)) return reply([text('I would start by measuring where the time goes before changing anything.')]);
    const have = (u.match(/^- \[(?:open|done)\] .+$/gm) ?? []).length;
    return reply([text(JSON.stringify({ reply: `For “${title}”, start by measuring, then fix the slowest part first. There ${have === 1 ? 'is 1 sub-task' : `are ${have} sub-tasks`} so far.`, subtasks: [{ title: 'Measure the load time of each dashboard query', why: 'It shows where the time goes before anything is changed.' }, { title: 'Add an index for the 15-minute block lookups', why: 'Block queries scan the whole table today.' }, { title: 'Agree the target load time with the plant users', why: 'It tells the team when to stop.' }] }))]);
  }
  if (/PROPOSAL-DRAFT/.test(sys)) {
    const u = all(body.messages[0]);
    const client = /Client: ([^\n]+)/.exec(u)?.[1] ?? '?';
    const kva = /([\d,]+) kVA/.exec(u)?.[1];
    return reply([text('Here it is:\n' + JSON.stringify({ title: `Open access for ${client}.`, titleTail: 'From analysis to power flow.', summary: 'Roadmap, tender and approvals up to power flow.', intro: 'With reference to our discussions, we submit our offer.', background: kva ? `${client} has a contract demand of ${kva} kVA.` : '', stats: kva ? [{ label: 'Contract demand', value: `${kva} kVA`, note: 'all units' }] : [] }))]);
  }
  const msgs = body.messages;
  const last = msgs[msgs.length - 1];
  const said = all(last);
  const first = msgs.find((m) => m.role === 'user' && m.content.some((b) => b.type === 'text' && !b.text.startsWith('(The person opened')));
  const convo = msgs.map(all).join('\n');
  const lastUserText = [...msgs].reverse().find((m) => m.role === 'user' && m.content.some((b) => b.type === 'text'));
  const ask = lastUserText ? all(lastUserText).toLowerCase() : '';
  // Answers to tool calls
  if (last.content[0]?.type === 'tool_result') {
    const prevUse = msgs[msgs.length - 2].content.filter((b) => b.type === 'tool_use');
    const names = prevUse.map((u) => u.name);
    if (names.includes('list_tasks') && /attachment/i.test(convo)) {
      const ids = [...said.matchAll(/\[([0-9a-f]{12})\]/g)].map((m) => m[1]);
      const fileId = /file_id ([0-9a-f]{16})/.exec(convo)?.[1] ?? 'none';
      if (!ids.length) return reply([text('I could not find a task for this file. Which task is it about?')]);
      return reply([
        text(`This is the Dasna bills note. It moves the review to 15 Jan. It belongs to [the savings note task](/?task=${ids[0]}).`),
        use('edit_task', { task_id: ids[0], due: '2027-01-15' }),
        use('add_comment', { task_id: ids[0], text: 'From the note: review moved to 15 Jan; October bills are in.' }),
        use('attach_file', { task_id: ids[0], file_id: fileId }),
      ]);
    }
    if (names.includes('list_tasks')) {
      const count = /^(\d+) task/m.exec(said)?.[1] ?? (said.match(/\[[0-9a-f]{12}\]/g)?.length || 'No');
      const first = /\[([0-9a-f]{12})\] ([^(]+)\(/.exec(said);
      return reply([text(`You have **${count}** open ${String(count) === '1' ? 'task' : 'tasks'}.${first ? `\n- First up: [${first[2].trim()}](/?task=${first[1]})` : ''}`)]);
    }
    if (names.includes('team_overview')) return reply([text(`Here are the numbers.\n${said.split('\n').slice(0, 3).join('\n')}`)]);
    if (names.includes('edit_task') || names.includes('add_comment') || names.includes('attach_file') || names.includes('create_task')) {
      const doneN = (said.match(/\[result\] Done\./g) ?? []).length;
      const refused = (said.match(/\[result\] (?!Done\.)(The person chose not|Not done)/g) ?? []).length;
      const errs = said.split('\n').filter((l) => l.startsWith('[result]') && !/Done\.|chose not|Not done/.test(l)).map((l) => l.replace('[result] ', ''));
      return reply([text(`Finished: ${doneN} done, ${refused} left out.${errs.length ? ` Problem: ${errs[0]}` : ''}`)]);
    }
    return reply([text('Looked it up.')]);
  }
  if (/busy/.test(ask)) return 'busy';
  if (/attachment/i.test(said)) {
    if (/minutes/.test(ask)) return reply([text('Thanks. Before I change anything: which client is this for, and who should own the action on the meter readings?')]);
    return reply([text('Let me find the task this belongs to.'), use('list_tasks', { scope: 'open', search: 'monthly open access' })]);
  }
  if (/opened you from this task/i.test(convo) && /next/.test(ask)) return reply([text(`Next on this task: ${/Task [0-9a-f]{12}: ([^\n]+)/.exec(convo)?.[1] ?? '?'}`)]);
  if (/plate|my tasks|my \d+ overdue|my overdue task/.test(ask)) return reply([use('list_tasks', { scope: 'mine' })]);
  if (/numbers|on time|team/.test(ask)) return reply([use('team_overview', { days: 30 })]);
  if (/assign/.test(ask) && /greenfield/.test(ask)) return reply([text('Here is the task I would assign. Check it, then approve.'), use('create_task', { title: 'Collect the interval meter data', assignee: 'Ravi Kumar', client: 'Greenfield Dairy', due: new Date(Date.now() + 7 * 864e5 + 5.5 * 36e5).toISOString().slice(0, 10), steps: ['Ask the plant for the meter export', 'Check for missing days'] })]);
  if (/assign/.test(ask)) {
    const t = /task (\w+)/.exec(ask);
    return reply([text('Here is the task I would assign.'), use('create_task', { title: 'Collect Dasna bills', assignee: 'Ravi Kumar', client: 'Moon Beverages', due: '2027-01-10', steps: ['Ask plant', 'Scan bills'] })]);
  }
  if (/change .*task/.test(ask)) {
    const tid = /\/\?task=([0-9a-f]{12})|task ([0-9a-f]{12})/.exec(convo);
    return reply([use('edit_task', { task_id: tid?.[1] ?? tid?.[2] ?? '', priority: 'high' })]);
  }
  return reply([text(`You said: ${ask.slice(0, 80)}`)]);
}

createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    let body = {};
    try { body = JSON.parse(raw); } catch {}
    const bad = check(req, body);
    const out = bad ? null : script(body);
    appendFileSync(LOG, JSON.stringify({ at: Date.now(), bad, model: body.model, system: (body.system ?? []).map((s) => s.text).join('').slice(0, 4000), tools: (body.tools ?? []).map((t) => t.name), messages: body.messages, out }) + '\n');
    if (bad) return res.writeHead(bad[0], { 'content-type': 'application/json' }).end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: bad[1] } }));
    if (out === 'busy') return res.writeHead(529, { 'content-type': 'application/json' }).end(JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }));
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
  });
}).listen(Number(process.env.MOCK_PORT ?? 3333), '127.0.0.1');
console.log('mock claude on', process.env.MOCK_PORT ?? 3333);
