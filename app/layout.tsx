import { Urbanist } from 'next/font/google';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { currentUser } from '../lib/auth';
import { getState } from '../lib/data';
import { chatOn, unreadDms } from '../lib/chat';
import { unseenOf } from '../lib/ops';
import { canOpen, PAGES } from '../lib/access';
import { menuSites, seatOf } from '../lib/sites';
import { logout } from './actions';
import { shelfOf } from '../lib/board';
import { dueState } from '../lib/data';
import { ShelfTabs } from './board';
import { cookies } from 'next/headers';
import { CurrentClient, Nav, SideToggle, Submit, Views } from './client';
import './globals.css';
import './lively.css';
import './comic.css';
import './glass.css';
import './haldiram/hx.css';

const urbanist = Urbanist({ subsets: ['latin'], display: 'swap', variable: '--font-urbanist' });

async function unreadCount() {
  const me = await currentUser();
  if (!me) return 0;
  const state = await getState();
  if (chatOn) {
    try {
      return (await unreadDms(state, me)).length;
    } catch (e) {
      console.error('chat: unread count failed', e);
      return 0;
    }
  }
  return state.messages.filter((m) => m.toId === me.id && !m.readAt).length;
}

// Speed: the title is fixed here. Page metadata is worked out again on every click, even when only the page changes, so
// counting unread messages here cost every click a trip to the chat database (the Haldiram page's task clicks too).
// The unread count goes into the tab title on the browser instead (Nav in client.tsx), from the count the frame already has.
export const metadata = {
  title: 'jouleWise Tasks',
  description: 'Team tasks for jouleWise.',
  robots: { index: false, follow: false },
};

export default async function Layout({ children }: { children: ReactNode }) {
  const me = await currentUser();
  const unread = await unreadCount();
  const state = await getState();
  const unseen = me ? unseenOf(state, me) : 0;
  // The left side: the views with their counts, and every client as a folder you can open (or drop a note on).
  const open = state.tasks.filter((t) => t.status === 'open');
  const counts = me
    ? {
        open: open.length,
        mine: open.filter((t) => t.assigneeId === me.id).length,
        given: open.filter((t) => t.createdById === me.id).length,
        tagged: open.filter((t) => t.tagIds?.includes(me.id)).length,
        late: open.filter((t) => dueState(t.due).late).length,
        closed: state.tasks.length - open.length,
      }
    : null;
  // The team for the left menu's Team list, with how many open tasks each has.
  const team = me
    ? state.users.filter((u) => u.active).map((u) => ({ id: u.id, name: u.name, open: open.filter((t) => t.assigneeId === u.id).length })).sort((a, b) => a.name.localeCompare(b.name))
    : [];
  // Projects this person is on, with how many of its open tasks are theirs. Admins see every project.
  const sites = me ? (await menuSites()).filter((s) => seatOf(s, me, state) !== 'none').sort((a, b) => a.name.localeCompare(b.name)) : [];
  const side = (await cookies()).get('jw_side')?.value === 'closed' ? 'closed' : 'open'; // the left menu, hidden or shown (see SideToggle)
  const wordmark = (
    <Link href="/" className="wordmark">jouleWise <span>Tasks</span></Link>
  );
  return (
    <html lang="en" className={urbanist.variable} data-theme="glass">
      <body>
        {me ? (
          <div className="shell" data-side={side}>
            <aside className="side">
              <div className="sidetop">{wordmark}<SideToggle at="menu" /></div>
              <Nav admin={me.role === 'admin'} unread={unread} unseen={unseen} team={team} />
              {counts && <Views counts={counts} />}
              <div className="sidepages">
                <p className="sidehead">Client pages</p>
                {PAGES.map((page) => {
                  const open = canOpen(me, state, page.key);
                  return (
                    <Link key={page.key} href={page.href} className={`hxlink${open ? '' : ' locked'}`} title={open ? undefined : 'Only people an admin lets in can open this page'}>
                      <span aria-hidden="true">{page.letter}</span> {page.name}
                      {!open && <svg className="lock" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-label="locked" role="img"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>}
                    </Link>
                  );
                })}
                {me.role === 'admin' && <Link href="/access" className="sidelink">Who can open them</Link>}
              </div>
              <div className="sidesites">
                <p className="sidehead">Projects</p>
                {sites.map((s) => {
                  const mine = s.tasks.filter((t) => t.status === 'open' && t.assigneeId === me.id).length;
                  return (
                    <Link key={s.id} href={`/projects/${s.slug}`} className="sitelink">
                      <span aria-hidden="true">{s.name[0].toUpperCase()}</span> {s.name}
                      {mine > 0 && <small className="sitecount" title="Your open tasks on this project">{mine}</small>}
                    </Link>
                  );
                })}
                <Link href="/projects" className="sidelink">{sites.length ? 'All your projects' : me.role === 'admin' ? 'Open the projects' : 'You are not on a project yet'}</Link>
              </div>
              <div className="sideclients">
                <p className="sidehead">Clients</p>
                <ShelfTabs shelf={shelfOf(state)} href={(key) => (key ? `/?project=${encodeURIComponent(key)}` : '/')} />
                <CurrentClient />
              </div>
              <div className="me">
                <Link href="/account" title="Your account">
                  <span className="avatar">{me.name.split(' ').map((word) => word[0]).slice(0, 2).join('').toUpperCase()}</span>
                  <span>{me.name}</span>
                </Link>
                <form action={logout}>
                  <Submit className="btn ghost sm" busy="Signing out…">Sign out</Submit>
                </form>
              </div>
            </aside>
            <main><SideToggle at="page" />{children}</main>
          </div>
        ) : (
          <main className="door">
            <header>
              {wordmark}
            </header>
            {children}
          </main>
        )}
      </body>
    </html>
  );
}
