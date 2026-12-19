import { originOf } from '../../../../lib/claude';

export function GET(request: Request) {
  const origin = originOf(request);
  return Response.json({ resource: `${origin}/mcp`, authorization_servers: [origin], bearer_methods_supported: ['header'], scopes_supported: ['tasks'], resource_name: 'jouleWise Tasks' }, { headers: { 'access-control-allow-origin': '*' } });
}
