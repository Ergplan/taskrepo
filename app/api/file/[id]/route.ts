import { currentUser } from '../../../../lib/auth';
import { canUse, chatOn, fileOwner, readFile } from '../../../../lib/chat';
import { getState } from '../../../../lib/data';

// Serves a task's file to the team, or a chat attachment only to people who can see the conversation it was shared in.
// Images and PDFs open in the browser; everything else downloads.
const inline = /^(image\/(png|jpeg|gif|webp)|application\/pdf)$/;
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await currentUser();
  if (!me) return new Response(null, { status: 401 });
  const { id } = await params;
  const state = await getState();
  // A file attached to a task: everyone on the team sees every task, so everyone may open it.
  let file: { name: string; type: string } | undefined = state.tasks.flatMap((t) => t.files ?? []).find((f) => f.id === id);
  if (!file) {
    if (!chatOn) return new Response(null, { status: 404 });
    const msg = await fileOwner(state, id);
    file = msg?.files.find((f) => f.id === id);
    if (!msg || !file || !canUse(msg.channel, me, state)) return new Response(null, { status: 404 });
  }
  const bytes = await readFile(id);
  if (!bytes) return new Response(null, { status: 404 });
  const show = inline.test(file.type);
  return new Response(new Uint8Array(bytes), {
    headers: {
      'content-type': show ? file.type : 'application/octet-stream',
      'content-disposition': `${show ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      'cache-control': 'private, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
