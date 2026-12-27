import type { State, User } from './data';

// Client pages: pages a client's own people use together with part of the jouleWise team. They are listed in the left
// menu for everyone on the team, but only those an admin lets in can open one (Client page access, /access).
// Super admins can always open them; so can a page's own admins and, for the Haldiram page, Haldiram's own people.
export const PAGES = [{ key: 'haldiram', name: 'Haldiram', href: '/haldiram', letter: 'H' }] as const;
export type PageKey = (typeof PAGES)[number]['key'];

export function canOpen(who: User, state: State, key: PageKey = 'haldiram') {
  // The record in the shared state, not the copy the sign-in check holds, so a change an admin just made counts at once.
  const u = state.users.find((x) => x.id === who.id) ?? state.guests.find((x) => x.id === who.id) ?? who;
  if (!u.active) return false;
  if (state.guests.some((g) => g.id === u.id)) return key === 'haldiram';
  if (!state.users.some((x) => x.id === u.id)) return false; // a client's person on a project site: never a client page
  return u.role === 'admin' || (key === 'haldiram' && u.hx === 'admin') || !!u.pages?.includes(key);
}

// Why a team member can open a page, for the access page.
export function accessOf(u: User, key: PageKey = 'haldiram'): 'super' | 'page-admin' | 'granted' | 'none' {
  if (u.role === 'admin') return 'super';
  if (key === 'haldiram' && u.hx === 'admin') return 'page-admin';
  return u.pages?.includes(key) ? 'granted' : 'none';
}
