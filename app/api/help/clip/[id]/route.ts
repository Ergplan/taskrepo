import { promises as fs } from 'node:fs';
import path from 'node:path';
import { currentUser } from '../../../../../lib/auth';
import { chapterFor } from '../../../../../lib/tutorial';

const PIECE = 4 * 1024 * 1024; // a function's answer has a size limit, so a long film goes out in pieces the player asks for in turn
// One chapter of the tutorial film, for signed-in team members. Answers byte ranges, which is how a browser plays and seeks a video.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await currentUser();
  if (!me) return new Response('Sign in first.', { status: 401 });
  const { id } = await params;
  const chapter = chapterFor(me, id);
  if (!chapter) return new Response('Not found.', { status: 404 });
  const file = path.join(process.cwd(), 'media', 'tutorial', `${chapter.id}.mp4`);
  const stat = await fs.stat(file).catch(() => null);
  if (!stat) return new Response('Not found.', { status: 404 });
  const size = stat.size;
  const common = { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' };
  const m = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '');
  let from = 0, to = size - 1, partial = false;
  if (m && (m[1] || m[2])) {
    partial = true;
    if (m[1]) { from = Number(m[1]); if (m[2]) to = Math.min(Number(m[2]), size - 1); }
    else from = Math.max(0, size - Number(m[2]));
    if (from > to || from >= size) return new Response(null, { status: 416, headers: { ...common, 'content-range': `bytes */${size}` } });
  }
  if (to - from + 1 > PIECE) { to = from + PIECE - 1; partial = true; }
  const handle = await fs.open(file, 'r');
  try {
    const bytes = Buffer.alloc(to - from + 1);
    await handle.read(bytes, 0, bytes.length, from);
    return new Response(new Uint8Array(bytes), { status: partial ? 206 : 200, headers: { ...common, 'content-length': String(bytes.length), ...(partial ? { 'content-range': `bytes ${from}-${to}/${size}` } : {}) } });
  } finally {
    await handle.close();
  }
}
