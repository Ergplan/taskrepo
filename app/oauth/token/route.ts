import { exchange } from '../../../lib/claude';

export async function POST(request: Request) {
  const type = request.headers.get('content-type') ?? '';
  const form = type.includes('application/json') ? new URLSearchParams(Object.entries(await request.json().catch(() => ({}))).map(([k, v]) => [k, String(v)])) : new URLSearchParams(await request.text());
  const out = await exchange(form);
  return Response.json(out, { status: 'error' in out ? 400 : 200, headers: { 'cache-control': 'no-store' } });
}
