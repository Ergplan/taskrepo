import { readFile, sql } from '../../../../../lib/chat';
import { hxMeOrNull, ready } from '../../../../../lib/hx';

// Serves a file from the Haldiram page to anyone signed in to it. Images and PDFs open in the browser; the rest download.
const inline = /^(image\/(png|jpeg|gif|webp)|application\/pdf)$/;
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await hxMeOrNull())) return new Response(null, { status: 401 });
  const { id } = await params;
  await ready();
  const rows = await sql()`select * from hx_files where id = ${id}`;
  if (!rows.length) return new Response(null, { status: 404 });
  const bytes = await readFile(id);
  if (!bytes) return new Response(null, { status: 404 });
  const f = rows[0];
  const show = inline.test(f.type);
  return new Response(new Uint8Array(bytes), {
    headers: {
      'content-type': show ? f.type : 'application/octet-stream',
      'content-disposition': `${show ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      'cache-control': 'private, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
