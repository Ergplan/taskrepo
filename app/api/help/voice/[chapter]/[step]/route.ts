import { currentUser } from '../../../../../../lib/auth';
import { chapterFor } from '../../../../../../lib/tutorial';
import { speak, VoiceError } from '../../../../../../lib/voice';

export const maxDuration = 120;
// The narration for one step of the tutorial, for signed-in team members. Only lines of the tutorial's own script are
// ever spoken, so nobody can use this to have other text read out.
export async function GET(_: Request, { params }: { params: Promise<{ chapter: string; step: string }> }) {
  const me = await currentUser();
  if (!me) return new Response('Sign in first.', { status: 401 });
  const { chapter, step } = await params;
  const line = chapterFor(me, chapter)?.steps.find((s) => s.id === step);
  if (!line) return new Response('Not found.', { status: 404 });
  try {
    const bytes = await speak(line.say);
    return new Response(new Uint8Array(bytes), { headers: { 'content-type': 'audio/wav', 'content-length': String(bytes.length), 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' } });
  } catch (e) {
    if (!(e instanceof VoiceError)) console.error('tutorial voice', e);
    else console.error('tutorial voice:', e.message);
    return new Response('The voice is not available right now.', { status: 503, headers: { 'cache-control': 'no-store' } });
  }
}
