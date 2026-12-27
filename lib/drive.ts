import { createSign } from 'node:crypto';

// Google Drive, for project files. The app signs in as a Google service account (GOOGLE_DRIVE_KEY: the account's JSON key,
// as it is or base64) and keeps every file in one shared drive (GOOGLE_DRIVE_ID). A service account has no storage of its
// own, so the shared drive is what holds the files; the account must be a Content manager of that drive.
// DRIVE_API_URL points the calls at a stand-in for tests and is ignored on the live site.

type Key = { client_email: string; private_key: string; token_uri?: string };
function keyOf(): Key | null {
  const raw = (process.env.GOOGLE_DRIVE_KEY ?? '').trim();
  if (!raw) return null;
  try {
    const k = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8')) as Key;
    return k.client_email && k.private_key ? k : null;
  } catch {
    return null;
  }
}
const standIn = process.env.VERCEL_ENV === 'production' ? '' : (process.env.DRIVE_API_URL ?? '').replace(/\/$/, '');
const API = standIn || 'https://www.googleapis.com';
const AUD = 'https://oauth2.googleapis.com/token';
export const DRIVE = (process.env.GOOGLE_DRIVE_ID ?? '').trim();
export const driveOn = !!(keyOf() && DRIVE);
export const CHUNK = 16 * 262144; // 4 MiB: a multiple of 256 KiB, as Drive asks, and under the 4.5 MB a request to this app may carry
export const MAX_FILE = 1024 * 1024 * 1024; // 1 GiB a file

export class DriveError extends Error {
  constructor(message: string, public status = 0) { super(message); }
}
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const shared = globalThis as unknown as { __jwDrive?: { token: string; until: number } };

async function token(): Promise<string> {
  const have = shared.__jwDrive;
  if (have && have.until > Date.now() + 60e3) return have.token;
  const k = keyOf();
  if (!k || !DRIVE) throw new DriveError('Google Drive is not connected yet.');
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: k.client_email, scope: 'https://www.googleapis.com/auth/drive', aud: AUD, iat: now, exp: now + 3600 })}`;
  let signature = '';
  try {
    signature = createSign('RSA-SHA256').update(body).sign(k.private_key).toString('base64url');
  } catch {
    throw new DriveError('The Google key in GOOGLE_DRIVE_KEY could not be read. Paste the service account’s JSON key again.');
  }
  const res = await fetch(standIn ? `${standIn}/token` : (k.token_uri ?? AUD), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${body}.${signature}` }) });
  const out = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !out.access_token) throw new DriveError(`Google did not accept the service account key${out.error_description ? `: ${out.error_description}` : '.'}`, res.status);
  shared.__jwDrive = { token: out.access_token, until: Date.now() + (out.expires_in ?? 3600) * 1000 };
  return out.access_token;
}
async function fail(res: Response, doing: string): Promise<never> {
  const out = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
  const why = out.error?.message ?? `Google answered ${res.status}`;
  throw new DriveError(res.status === 404 ? `${doing}: Google cannot find it. Check that the service account is a Content manager of the shared drive.` : `${doing}: ${why}`, res.status);
}
async function call(path: string, init: RequestInit = {}) {
  return fetch(`${API}${path}`, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), authorization: `Bearer ${await token()}` } });
}
const ALL = 'supportsAllDrives=true';
const FOLDER = 'application/vnd.google-apps.folder';

// The shared drive's name: proof that the key works and the account can see the drive.
export async function check(): Promise<string> {
  const res = await call(`/drive/v3/drives/${encodeURIComponent(DRIVE)}?fields=id,name`);
  if (!res.ok) await fail(res, 'Opening the shared drive');
  return ((await res.json()) as { name: string }).name;
}
// The folder with this name under `parent` (the shared drive itself when empty), made if it is not there.
export async function folder(name: string, parent = ''): Promise<string> {
  const up = parent || DRIVE;
  const q = `name = '${name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}' and '${up}' in parents and mimeType = '${FOLDER}' and trashed = false`;
  const found = await call(`/drive/v3/files?${new URLSearchParams({ q, fields: 'files(id,name)', corpora: 'drive', driveId: DRIVE, includeItemsFromAllDrives: 'true', supportsAllDrives: 'true' })}`);
  if (!found.ok) await fail(found, 'Looking for the project folder');
  const id = ((await found.json()) as { files?: { id: string }[] }).files?.[0]?.id;
  if (id) return id;
  const made = await call(`/drive/v3/files?${ALL}&fields=id`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, mimeType: FOLDER, parents: [up] }) });
  if (!made.ok) await fail(made, 'Making the project folder');
  return ((await made.json()) as { id: string }).id;
}
// Opens an upload: Drive answers with an address that takes the file's bytes, piece by piece.
export async function begin(name: string, type: string, size: number, parent: string): Promise<string> {
  const res = await call(`/upload/drive/v3/files?uploadType=resumable&${ALL}&fields=id,name,size,webViewLink`, {
    method: 'POST', headers: { 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-type': type, 'x-upload-content-length': String(size) }, body: JSON.stringify({ name, parents: [parent] }),
  });
  const session = res.headers.get('location');
  if (!res.ok || !session) await fail(res, 'Starting the upload');
  return session!;
}
export type Sent = { done: false; next: number } | { done: true; id: string; link: string };
export async function send(session: string, bytes: Buffer, start: number, total: number): Promise<Sent> {
  if (!session.startsWith(`${API}/`)) throw new DriveError('That upload cannot be continued.');
  const res = await fetch(session, { method: 'PUT', headers: { 'content-length': String(bytes.length), 'content-range': `bytes ${start}-${start + bytes.length - 1}/${total}` }, body: new Uint8Array(bytes) });
  if (res.status === 308) {
    const got = /bytes=0-(\d+)/.exec(res.headers.get('range') ?? '');
    return { done: false, next: got ? Number(got[1]) + 1 : 0 };
  }
  if (!res.ok) await fail(res, 'Sending the file');
  const file = (await res.json()) as { id: string; webViewLink?: string };
  return { done: true, id: file.id, link: file.webViewLink ?? '' };
}
// Bytes `from` to `to` (inclusive) of a stored file.
export async function read(id: string, from: number, to: number): Promise<Response> {
  const res = await call(`/drive/v3/files/${encodeURIComponent(id)}?alt=media&${ALL}`, { headers: { range: `bytes=${from}-${to}` } });
  if (!res.ok) await fail(res, 'Reading the file');
  return res;
}
// Into the shared drive's bin, where it can be brought back for 30 days. The app never deletes a file for good.
export async function trash(id: string) {
  const res = await call(`/drive/v3/files/${encodeURIComponent(id)}?${ALL}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ trashed: true }) });
  if (!res.ok && res.status !== 404) await fail(res, 'Removing the file');
}
