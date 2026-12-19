import { get, put } from '@vercel/blob';
import { NextResponse } from 'next/server';
import { mailOn } from '../../../lib/mail';
import { Conflict, readDoc, stats, usingBlob, writeDoc } from '../../../lib/store';

export const dynamic = 'force-dynamic';
let lastTest = 0;
const pad = 'jouleWise Tasks storage self-test. '.repeat(200);
type Scratch = { n: number; pad: string };
const scratch = (n: number): Scratch => ({ n, pad });
const drain = async (found: Awaited<ReturnType<typeof get>>) => (found?.stream ? new Response(found.stream).text() : '');

// GET /api/health says the app is up and how many storage calls this server instance has made.
// It touches storage only for the self-test below, which runs on a scratch document (never team data),
// only while STORE_SELFTEST=1 is set on the project, and at most once every 30 seconds.
export async function GET(request: Request) {
  const out: Record<string, unknown> = { ok: true, store: usingBlob ? 'blob' : 'file', mail: mailOn ? 'on' : 'off' };
  if (process.env.STORE_SELFTEST === '1' && usingBlob && new URL(request.url).searchParams.has('deep') && Date.now() - lastTest > 30000) {
    lastTest = Date.now();
    try {
      const file = 'db/selftest.json';
      const saved = await put(file, JSON.stringify(scratch(1)), { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true });
      const plain = await get(file, { access: 'private', useCache: false });
      const identity = await get(file, { access: 'private', useCache: false, headers: { 'accept-encoding': 'identity' } });
      await drain(plain);
      await drain(identity);
      out.tags = {
        fromSave: saved.etag,
        fromRead: plain?.blob.etag,
        readEncoding: plain?.headers.get('content-encoding'),
        fromUncompressedRead: identity?.blob.etag,
        uncompressedEncoding: identity?.headers.get('content-encoding'),
      };
      const first = await readDoc('selftest', () => scratch(0));
      try {
        await writeDoc('selftest', scratch(2), first.etag);
        out.readThenSave = true;
      } catch (e) {
        out.readThenSave = String(e);
      }
      const again = await readDoc('selftest', () => scratch(0));
      out.readIsFreshAfterSave = again.data.n === 2;
      try {
        await writeDoc('selftest', scratch(3), again.etag);
        out.secondReadThenSave = true;
      } catch (e) {
        out.secondReadThenSave = String(e);
      }
      try {
        await writeDoc('selftest', scratch(-1), first.etag);
        out.staleSaveBlocked = false;
      } catch (e) {
        out.staleSaveBlocked = e instanceof Conflict;
      }
    } catch (e) {
      out.selftestError = String(e);
    }
  }
  out.stats = { ...stats };
  return NextResponse.json(out);
}
