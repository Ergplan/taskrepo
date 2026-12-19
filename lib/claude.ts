import { createHash } from 'node:crypto';
import { sign, unsign } from './auth';
import { change, getState, type User } from './data';

// Sign-in for each person's Claude (OAuth 2.1 with PKCE). Everything is a signed token, so nothing extra is stored:
// a person's tokens stop working when they change password, are deactivated, or press Disconnect (which raises `cv`).
export const originOf = (request: Request) => {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '');
  const url = new URL(request.url);
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? url.host;
  const proto = request.headers.get('x-forwarded-proto') ?? url.protocol.replace(':', '');
  return `${proto}://${host}`;
};

// Only Claude's own sign-in return addresses, and addresses on the person's own computer (Claude Code), are accepted.
export function allowedReturn(uri: string) {
  try {
    const u = new URL(uri);
    if (u.protocol === 'https:' && ['claude.ai', 'claude.com'].includes(u.hostname) && u.pathname === '/api/mcp/auth_callback') return true;
    return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  } catch {
    return false;
  }
}

type Client = { r: string[]; n: string };
export function clientOf(clientId: string): { name: string; returns: (uri: string) => boolean } | null {
  if (clientId.startsWith('jwc.')) {
    const c = unsign<Client & { exp?: number }>(clientId.slice(4));
    return c ? { name: c.n || 'Claude', returns: (uri) => c.r.includes(uri) && allowedReturn(uri) } : null;
  }
  try {
    const u = new URL(clientId); // Claude's published identity: a client ID document on Claude's own site
    if (u.protocol === 'https:' && ['claude.ai', 'claude.com'].includes(u.hostname)) return { name: 'Claude', returns: allowedReturn };
  } catch {}
  return null;
}

export const registerClient = (uris: string[], name: string) => `jwc.${sign({ r: uris, n: name.slice(0, 60) })}`;

const sha = (text: string) => createHash('sha256').update(text).digest('base64url');
const HOUR = 36e5;

export function issueCode(user: User, clientId: string, redirectUri: string, challenge: string) {
  return sign({ k: 'code', u: user.id, sv: user.sv, cv: user.cv ?? 0, c: clientId, r: redirectUri, ch: challenge, exp: Date.now() + 5 * 60e3 });
}

type Grant = { k: string; u: string; sv: number; cv: number; c: string; r?: string; ch?: string; exp: number };

async function holder(grant: Grant | null, kind: string) {
  if (!grant || grant.k !== kind) return null;
  const user = (await getState()).users.find((u) => u.id === grant.u);
  return user && user.active && user.sv === grant.sv && (user.cv ?? 0) === grant.cv ? user : null;
}

async function pair(user: User, clientId: string) {
  const base = { u: user.id, sv: user.sv, cv: user.cv ?? 0, c: clientId };
  await change((state) => {
    const u = state.users.find((x) => x.id === user.id);
    if (u) u.claudeAt = Date.now();
  });
  return {
    access_token: sign({ k: 'at', ...base, exp: Date.now() + 8 * HOUR }),
    token_type: 'Bearer',
    expires_in: 8 * 3600,
    refresh_token: sign({ k: 'rt', ...base, exp: Date.now() + 90 * 24 * HOUR }),
    scope: 'tasks',
  };
}

export async function exchange(form: URLSearchParams) {
  const kind = form.get('grant_type');
  if (kind === 'authorization_code') {
    const grant = unsign<Grant>(form.get('code') ?? '');
    const user = await holder(grant, 'code');
    if (!user || !grant) return { error: 'invalid_grant', error_description: 'The sign-in code is wrong or has expired.' };
    if (form.get('client_id') && form.get('client_id') !== grant.c) return { error: 'invalid_grant', error_description: 'The code was made for another client.' };
    if (form.get('redirect_uri') && form.get('redirect_uri') !== grant.r) return { error: 'invalid_grant', error_description: 'The return address does not match.' };
    if (!grant.ch || sha(form.get('code_verifier') ?? '') !== grant.ch) return { error: 'invalid_grant', error_description: 'The code verifier does not match.' };
    return pair(user, grant.c);
  }
  if (kind === 'refresh_token') {
    const grant = unsign<Grant>(form.get('refresh_token') ?? '');
    const user = await holder(grant, 'rt');
    if (!user || !grant) return { error: 'invalid_grant', error_description: 'This Claude connection was signed out. Connect again.' };
    return pair(user, grant.c);
  }
  return { error: 'unsupported_grant_type' };
}

export async function personOf(request: Request) {
  const raw = request.headers.get('authorization') ?? '';
  const token = raw.toLowerCase().startsWith('bearer ') ? raw.slice(7).trim() : '';
  return holder(unsign<Grant>(token), 'at');
}
