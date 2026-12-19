import { saveFile, sql } from '../../../../lib/chat';
import { getState } from '../../../../lib/data';
import { audience, hxMail, hxMeOrNull, log, peopleOf, ready, snapshot } from '../../../../lib/hx';
import { notify } from '../../../../lib/mail';

// Uploads files to a task (up to 5 at a time, 4 MB each). Anyone on the Haldiram page can upload.
export async function POST(request: Request) {
  const me = await hxMeOrNull();
  if (!me) return Response.json({ error: 'Sign in first.' }, { status: 401 });
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: 'Files must be under 4 MB each.' }, { status: 400 });
  }
  await ready();
  const t = (await snapshot()).tasks.find((x) => x.id === String(form.get('task') ?? ''));
  if (!t) return Response.json({ error: 'That task no longer exists.' }, { status: 404 });
  const files = form.getAll('files').filter((f): f is File => typeof f !== 'string' && f.size > 0).slice(0, 5);
  if (!files.length) return Response.json({ error: 'Choose a file first.' }, { status: 400 });
  const saved: string[] = [];
  try {
    for (const f of files) {
      const s = await saveFile(f);
      await sql()`insert into hx_files ${sql()({ id: s.id, task_id: t.id, name: s.name, type: s.type, size: s.size, by_id: me.user.id, at: Date.now() })}`;
      saved.push(s.name);
    }
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : 'That file could not be saved.', saved }, { status: 400 });
  }
  await sql()`update hx_tasks set updated = ${Date.now()} where id = ${t.id}`;
  await log(t.id, me.user.id, `uploaded ${saved.join(', ')}`);
  const people = peopleOf(await getState()).filter((p) => p.active);
  notify((await audience(t)).flatMap((id) => {
    const to = people.find((p) => p.id === id);
    return to ? [hxMail(to.user, me.user, `New file: ${t.title}`, `${me.user.name} uploaded ${saved.length === 1 ? 'a file' : `${saved.length} files`} to this task.`, t.title, saved.join(', '), undefined, t.id)] : [];
  }));
  return Response.json({ saved });
}
