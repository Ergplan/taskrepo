import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { freshPeople, getPeople, getUsers, type User } from './data';

const COOKIE = 'jw_session';
const MONTH = 60 * 60 * 24 * 30;

function secret() {
  const value = process.env.SESSION_SECRET;
  if (value) return value;
  if (process.env.VERCEL) throw new Error('SESSION_SECRET is not set.');
  return 'local-development-only';
}
const mac = (text: string) => createHmac('sha256', secret()).update(text).digest('base64url');

export function sameText(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}

export function checkPassword(password: string, stored: string | null) {
  if (!stored) return false;
  const [salt, hash] = stored.split(':');
  return sameText(scryptSync(password, salt, 64).toString('hex'), hash);
}

export const newToken = () => randomBytes(24).toString('base64url');

export async function startSession(user: User) {
  const body = Buffer.from(JSON.stringify({ id: user.id, sv: user.sv, exp: Date.now() + MONTH * 1000 })).toString('base64url');
  (await cookies()).set(COOKIE, `${body}.${mac(body)}`, {
    httpOnly: true,
    secure: !!process.env.VERCEL,
    sameSite: 'lax',
    path: '/',
    maxAge: MONTH,
  });
}

export async function endSession() {
  (await cookies()).delete(COOKIE);
}

// Anyone signed in: a team member or one of Haldiram's people. Only the Haldiram page uses this.
export async function anyUser(): Promise<User | null> {
  const raw = (await cookies()).get(COOKIE)?.value;
  if (!raw) return null;
  const [body, signature] = raw.split('.');
  if (!body || !signature || !sameText(signature, mac(body))) return null;
  let session: { id: string; sv: number; exp: number };
  try {
    session = JSON.parse(Buffer.from(body, 'base64url').toString());
  } catch {
    return null;
  }
  if (!session || session.exp < Date.now()) return null;
  const ok = (u?: User) => !!u && u.active && u.sv === session.sv;
  let user = (await getPeople()).find((u) => u.id === session.id);
  // A newer session than this copy knows about (just signed in or changed password elsewhere): check storage.
  if (!ok(user) && (!user || user.sv < session.sv)) user = (await freshPeople()).find((u) => u.id === session.id);
  return ok(user) ? user! : null;
}

// A team member. Haldiram's people are not, so every page, action and API outside the Haldiram page treats them as signed out.
export async function currentUser(): Promise<User | null> {
  const user = await anyUser();
  if (!user) return null;
  return (await getUsers()).some((u) => u.id === user.id) ? user : null;
}

export async function requireUser(): Promise<User> {
  const user = await anyUser();
  if (!user) redirect('/login');
  // Not on the team: a client's own person goes to their project, one of Haldiram's people to the Haldiram page.
  if (!(await getUsers()).some((u) => u.id === user.id)) redirect(user.site ? '/projects' : '/haldiram');
  return user;
}

// Signed, tamper-proof tokens for the Claude connector: the payload is readable, the signature proves this server made it.
export function sign(payload: Record<string, unknown>) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${mac(`claude:${body}`)}`;
}
export function unsign<T extends { exp?: number }>(token: string): T | null {
  const [body, signature] = String(token ?? '').split('.');
  if (!body || !signature || !sameText(signature, mac(`claude:${body}`))) return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString()) as T;
    return data.exp && data.exp < Date.now() ? null : data;
  } catch {
    return null;
  }
}
