import { originOf, personOf } from '../../lib/claude';
import { today } from '../../lib/data';
import * as ops from '../../lib/ops';
import { call, tools } from '../../lib/tools';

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
