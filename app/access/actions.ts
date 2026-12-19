'use server';
import { redirect } from 'next/navigation';
import { PAGES, type PageKey } from '../../lib/access';
import { requireUser } from '../../lib/auth';
import { changeUsers } from '../../lib/data';

const go = (key: 'done' | 'error', text: string): never => redirect(`/access?${key}=${encodeURIComponent(text)}`);

// An admin lets a team member into a client page, or takes them off it. Super admins can always open every page.
export async function setAccess(form: FormData) {
  const me = await requireUser();
  if (me.role !== 'admin') redirect('/');
  const key = String(form.get('page') ?? '') as PageKey;
  const page = PAGES.find((p) => p.key === key);
  const on = form.get('on') === 'yes';
  if (!page) go('error', 'That client page does not exist.');
  let done = '';
  let refused = '';
  await changeUsers((users) => {
    const u = users.find((x) => x.id === String(form.get('id') ?? ''));
    if (!u) return void (refused = 'That person is no longer on the team.');
    if (u.role === 'admin') return void (refused = `${u.name} is an admin of jouleWise Tasks and can always open client pages.`);
    const list = new Set(u.pages ?? []);
    if (on) list.add(page!.key);
    else {
      list.delete(page!.key);
      // Off the page altogether, so no longer one of its admins either.
      if (page!.key === 'haldiram') delete u.hx;
    }
    u.pages = [...list];
    done = on ? `${u.name} can now open the ${page!.name} page.` : `${u.name} can no longer open the ${page!.name} page.`;
  });
  if (refused) go('error', refused);
  go('done', done);
}
