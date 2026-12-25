'use server';
import { redirect } from 'next/navigation';
import { requireUser } from '../../lib/auth';
import { agentOn, AGENT_MODEL } from '../../lib/agent';
import { getState, today } from '../../lib/data';
import * as ops from '../../lib/ops';
import * as pr from '../../lib/proposals';
const NEW_CLIENT = '__new'; // the same value as in ../pick (a client module, so not imported here)

const text = (form: FormData, key: string) => String(form.get(key) ?? '').trim();
type Out = { ok: true; at?: number; id?: string } | { ok: false; error: string };

async function guard(work: () => Promise<Out>): Promise<Out> {
  try {
    return await work();
  } catch (e) {
    if (e instanceof pr.Refused || e instanceof ops.Refused) return { ok: false, error: e.message };
    console.error('proposals:', e);
    return { ok: false, error: 'That did not save. Try again in a moment.' };
  }
}

// New proposal: client (or a new one typed in), letterhead, and the blocks ticked on the way in.
export async function startProposal(form: FormData) {
  const me = await requireUser();
  let client = text(form, 'project');
  let id = '';
  try {
    if (client === NEW_CLIENT) client = (await ops.addClient(me, text(form, 'newClient'), text(form, 'different') === 'on')).name;
    const known = ops.clientNames(await getState());
    client = known.find((n) => n.toLowerCase() === client.toLowerCase()) ?? '';
    if (!client) throw new pr.Refused('Choose the client.');
    id = (await pr.createProposal(me, client, text(form, 'issuerId'), today(), form.getAll('block').map(String), text(form, 'type'))).id;
  } catch (e) {
    if (e instanceof pr.Refused || e instanceof ops.Refused) redirect(`/proposals/new?${new URLSearchParams({ error: e.message, ...(text(form, 'type') ? { type: text(form, 'type') } : {}) })}`);
    throw e;
  }
  redirect(`/proposals/${id}`);
}

export async function saveProposal(data: Record<string, unknown>): Promise<Out> {
  const me = await requireUser();
  return guard(async () => ({ ok: true, at: (await pr.saveProposal(me, data)).updatedAt }));
}

export async function newVersion(id: string): Promise<Out> {
  const me = await requireUser();
  return guard(async () => ({ ok: true, id: (await pr.newVersion(me, id)).id }));
}

export async function deleteProposal(id: string): Promise<Out> {
  const me = await requireUser();
  return guard(async () => {
    await pr.deleteProposal(me, id);
    return { ok: true };
  });
}

// When a proposal is accepted, each stage becomes a task under the client, with the scope lines as its checklist.
export async function makeTasks(id: string, assigneeId: string, due: string): Promise<Out> {
  const me = await requireUser();
  return guard(async () => {
    const p = await pr.proposal(id);
    if (!p) throw new pr.Refused('That proposal was deleted.');
    if (!p.items.length) throw new pr.Refused('Tick at least one block first.');
    const state = await getState();
    const made: string[] = [];
    for (const [i, it] of p.items.entries()) {
      const fields = ops.checkFields({ title: `${it.title} (${p.ref}, stage ${i + 1})`, details: [it.receives && `Deliverable: ${it.receives}`, it.timing && `Timing: ${it.timing}`].filter(Boolean).join('\n'), assigneeId, priority: 'normal', due, project: p.client }, state);
      const steps = pr.doesLines(it).map((d) => d.replace(/\*\*/g, '').replace(/^([^.]{3,60})\.\s.*$/, '$1')).slice(0, 20);
      made.push((await ops.createTask(me, fields, steps)).id);
    }
    await pr.setTasks(id, made);
    return { ok: true };
  });
}

export async function saveBlock(data: Record<string, unknown>): Promise<Out> {
  const me = await requireUser();
  return guard(async () => ({ ok: true, id: (await pr.saveBlock(me, data)).id }));
}
export async function deleteBlock(id: string): Promise<Out> {
  const me = await requireUser();
  return guard(async () => {
    await pr.deleteBlock(me, id);
    return { ok: true };
  });
}
export async function saveIssuer(data: Record<string, unknown>): Promise<Out> {
  const me = await requireUser();
  return guard(async () => ({ ok: true, id: (await pr.saveIssuer(me, data)).id }));
}

// Claude writes the client-specific parts (title, summary, opening, background, key figures) from the notes given
// and the blocks ticked. Nothing is saved: the editor fills the boxes and the person changes what they like.
export type Draft = { title: string; titleTail: string; summary: string; subject: string; intro: string; background: string; stats: pr.Stat[] };
export async function draftWithClaude(id: string, notes: string): Promise<{ ok: true; draft: Draft } | { ok: false; error: string }> {
  await requireUser();
  if (!agentOn()) return { ok: false, error: 'Claude is not switched on. An admin adds ANTHROPIC_API_KEY on Vercel.' };
  const p = await pr.proposal(id);
  if (!p) return { ok: false, error: 'That proposal was deleted.' };
  const issuer = (await pr.issuers()).find((i) => i.id === p.issuerId);
  const scope = p.items.map((it, i) => `Stage ${i + 1}: ${it.title} (${it.timing}). Receives: ${it.receives}`).join('\n');
  const sys = 'PROPOSAL-DRAFT. You write the client-specific opening of an Indian energy consultancy\'s techno-commercial proposal. ' +
    'Use plain, specific business English in the style of a short formal letter. Use only facts given in the notes or the scope; never invent figures, names or savings. ' +
    'If the notes give no figures, return an empty stats list. Answer with one JSON object only, no other text, with keys: ' +
    'title (the headline, under 60 characters, naming the site or the work, e.g. "130 MW AC solar park, Jhansi" or "RE100 open access, Punjab and MP units"), ' +
    'subject (the subject line of the letter: one sentence that starts with the kind of proposal and names the site or work), ' +
    'intro (the opening paragraph after "Dear Sir," referring to discussions, 2 to 4 sentences), background (one or two short paragraphs on the client\'s situation from the notes; empty if the notes say nothing), ' +
    'stats (up to 4 objects {label, value, note} with key figures from the notes).';
  const user = `Issuer: ${issuer?.legal ?? ''}\nClient: ${p.toName || p.client}\nProposal kind: ${p.kind}\nScope ticked:\n${scope || '(none yet)'}\n\nNotes from the team:\n${notes.slice(0, 6000) || '(none)'}`;
  try {
    const res = await fetch(`${process.env.ANTHROPIC_API_URL || 'https://api.anthropic.com'}/v1/messages`, {
      method: 'POST',
      headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY!, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: AGENT_MODEL, max_tokens: 2000, system: [{ type: 'text', text: sys }], messages: [{ role: 'user', content: [{ type: 'text', text: user }] }] }),
      signal: AbortSignal.timeout(90_000),
    });
    if (!res.ok) {
      console.error('proposals: Claude said', res.status, (await res.text()).slice(0, 300));
      return { ok: false, error: res.status === 401 || res.status === 403 ? 'The Claude key on the server is not accepted.' : 'Claude is busy right now. Try again in a minute.' };
    }
    const out = (await res.json()) as { content: { type: string; text?: string }[] };
    const raw = out.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    const json = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)) as Partial<Draft>;
    const s = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n);
    return {
      ok: true,
      draft: {
        title: s(json.title, 200), titleTail: '', summary: '', subject: s(json.subject, 300), intro: s(json.intro, 4000), background: s(json.background, 8000),
        stats: (Array.isArray(json.stats) ? json.stats : []).slice(0, 4).map((x) => ({ label: s(x?.label, 40), value: s(x?.value, 30), note: s(x?.note, 80) })),
      },
    };
  } catch (e) {
    console.error('proposals: draft failed', e);
    return { ok: false, error: 'Claude could not write that. Try again.' };
  }
}
