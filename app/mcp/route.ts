import { originOf, personOf } from '../../lib/claude';
import { today } from '../../lib/data';
import * as ops from '../../lib/ops';
import { call, tools } from '../../lib/tools';
import { callPr, prTools } from '../../lib/pr-tools';
import { callSite, siteTools } from '../../lib/site-tools';
import { Refused as SiteRefused } from '../../lib/sites';
import { Refused as PrRefused } from '../../lib/proposals';

const allTools = [...tools, ...prTools, ...siteTools];

// jouleWise Tasks as an MCP server, so each person's Claude can read and update tasks as them.
// Streamable HTTP, answered as plain JSON with no session, which Claude supports.
export const dynamic = 'force-dynamic';

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];
type Rpc = { jsonrpc: '2.0'; id?: string | number | null; method: string; params?: Record<string, unknown> };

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
        instructions: `You are connected to jouleWise Tasks as ${me.name}. Use whats_new for a short brief of what changed since they last checked, list_tasks to see their tasks, get_task for detail, and the other tools to act as them. Dates are in India time; today is ${today()}. Projects: list_projects and get_project show the person's projects with their plans, key dates and open tasks; add, close and comment on project tasks and report activity progress with the project tools; plans, dates, people, files and designs are changed in the app. Proposals: read proposal_templates first and build only from the standard blocks and letterheads; fees and payment terms are standard and cannot be changed through these tools; you may reword a block for one client with rewrite_block (work streams, opening sentence, summary), keeping its scope; fill the cover with edit_proposal_text (Kind Attn, subject, headline figures, key terms); write plain, clear English; every result ends with Checks, and a proposal is ready only when it shows no errors. Ask the person for anything missing (such as the addressee's address) instead of guessing.`,
      });
    }
    case 'ping':
      return reply(msg.id, {});
    case 'tools/list':
      return reply(msg.id, { tools: allTools });
    case 'tools/call': {
      const name = String(msg.params?.name ?? '');
      if (!allTools.some((t) => t.name === name)) return fail(msg.id, -32602, `Unknown tool ${name}`);
      try {
        const args = (msg.params?.arguments as Record<string, unknown>) ?? {};
        const text = siteTools.some((t) => t.name === name) ? await callSite(me, name, args) : prTools.some((t) => t.name === name) ? await callPr(me, name, args) : await call(me, name, args);
        return reply(msg.id, { content: [{ type: 'text', text }], isError: false });
      } catch (e) {
        if (e instanceof ops.Refused || e instanceof PrRefused || e instanceof SiteRefused) return reply(msg.id, { content: [{ type: 'text', text: e.message }], isError: true });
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
