import { anyUser } from '../../../../../lib/auth';
import { getState } from '../../../../../lib/data';
import { CHUNK, DriveError, read } from '../../../../../lib/drive';
import { fileFor, sendPiece } from '../../../../../lib/site-files';
import { Refused } from '../../../../../lib/sites';

export const maxDuration = 60;
type Ctx = { params: Promise<{ id: string }> };
const oops = (e: unknown, what: string) => {
  if (e instanceof Refused) return Response.json({ error: e.message }, { status: 400 });
  if (e instanceof DriveError) return Response.json({ error: e.message }, { status: 502 });
  console.error('project files:', e);
  return Response.json({ error: what }, { status: 500 });
};

// One piece of an upload that POST /api/projects/files opened: ?site=<project>&start=<first byte>, the bytes as the body.
export async function PUT(request: Request, { params }: Ctx) {
  const me = await anyUser();
  if (!me) return Response.json({ error: 'Sign in first.' }, { status: 401 });
  const { id } = await params;
  const q = new URL(request.url).searchParams;
  if (Number(request.headers.get('content-length') ?? 0) > CHUNK) return Response.json({ error: 'That piece is too large.' }, { status: 413 });
  try {
    const bytes = Buffer.from(await request.arrayBuffer());
    return Response.json(await sendPiece(q.get('site') ?? '', me, await getState(), id, Number(q.get('start') ?? -1), bytes));
  } catch (e) {
    return oops(e, 'That piece could not be saved. Try again in a moment.');
  }
}

// Part of a stored file: ?site=<project>&from=<first byte>&to=<last byte>, at most one piece at a time.
// Always sent as a download, never as a page, so a file's contents cannot run in the app.
export async function GET(request: Request, { params }: Ctx) {
  const me = await anyUser();
  if (!me) return Response.json({ error: 'Sign in first.' }, { status: 401 });
  const { id } = await params;
  const q = new URL(request.url).searchParams;
  try {
    const file = await fileFor(q.get('site') ?? '', me, await getState(), id);
    const from = Math.max(0, Math.floor(Number(q.get('from') ?? 0)) || 0);
    const to = Math.min(file.size - 1, q.get('to') === null ? from + CHUNK - 1 : Math.floor(Number(q.get('to'))), from + CHUNK - 1);
    if (!(from <= to)) return Response.json({ error: 'That part of the file does not exist.' }, { status: 416 });
    const res = await read(file.driveId, from, to);
    return new Response(res.body, {
      headers: {
        'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
        'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store', 'x-file-size': String(file.size), 'x-file-range': `${from}-${to}`,
      },
    });
  } catch (e) {
    return oops(e, 'That file could not be opened. Try again in a moment.');
  }
}
