import { currentUser } from '../../../../lib/auth';
import { readDoc } from '../../../../lib/store';

// Serves a folder's logo to signed-in people. The address carries the logo's version, so browsers can keep it.
const kept = new Map<string, { version: string; type: string; bytes: Buffer }>();

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return new Response(null, { status: 401 });
  const { id } = await params;
  const version = new URL(request.url).searchParams.get('v') ?? '';
  if (!/^[0-9a-f]{12}$/.test(id)) return new Response(null, { status: 404 });
  let hit = kept.get(id);
  if (!hit || hit.version !== version) {
    const doc = await readDoc(`logo-${id}`, () => ({ type: '', data: '' }));
    if (!doc.data.data) return new Response(null, { status: 404 });
    hit = { version, type: doc.data.type, bytes: Buffer.from(doc.data.data, 'base64') };
    kept.set(id, hit);
  }
  return new Response(new Uint8Array(hit.bytes), {
    headers: { 'content-type': hit.type, 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" },
  });
}
