import { anyUser } from '../../../../lib/auth';
import { getState } from '../../../../lib/data';
import { DriveError } from '../../../../lib/drive';
import { beginUpload } from '../../../../lib/site-files';
import { Refused } from '../../../../lib/sites';

export const maxDuration = 60;

// Starts a file upload to a project: { site, name, type, size, where | taskId }. Answers with the upload's id and piece size.
export async function POST(request: Request) {
  const me = await anyUser();
  if (!me) return Response.json({ error: 'Sign in first.' }, { status: 401 });
  let raw: Record<string, unknown>;
  try {
    raw = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: 'That request could not be read.' }, { status: 400 });
  }
  try {
    return Response.json(await beginUpload(String(raw.site ?? ''), me, await getState(), raw));
  } catch (e) {
    if (e instanceof Refused) return Response.json({ error: e.message }, { status: 400 });
    if (e instanceof DriveError) return Response.json({ error: e.message }, { status: 502 });
    console.error('project files:', e);
    return Response.json({ error: 'The upload could not be started. Try again in a moment.' }, { status: 500 });
  }
}
