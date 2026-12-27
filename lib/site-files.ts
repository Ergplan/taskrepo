import { randomBytes } from 'node:crypto';
import type { State, User } from './data';
import * as drive from './drive';
import { allSites, clean, note, on, Refused, runs, seatOf, type Pending, type SFile, type Site, works } from './sites';

// Project files. They live in Google Drive: one folder per project in the shared drive, one folder inside it per work
// stream. People upload and open them through the app, which checks on every request that they are on the project.

const newId = () => randomBytes(6).toString('hex');
export const sizeText = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`);
const safeName = (raw: unknown) => clean(String(raw ?? '').replace(/[\\/\u0000-\u001f<>:"|?*]+/g, ' '), 150).replace(/^[.\s]+/, '');

async function siteFor(siteId: string, me: User, state: State) {
  const site = (await allSites(state)).find((s) => s.id === siteId);
  const seat = site ? seatOf(site, me, state) : 'none';
  if (!site || seat === 'none') throw new Refused('That project is not open to you.');
  return { site, seat };
}
// The Drive folder for a work stream, making the project's folder and the stream's folder the first time.
async function folderFor(site: Site, me: User, state: State, streamId: string) {
  const have = site.folders?.streams[streamId];
  if (have) return have;
  const stream = site.streams.find((s) => s.id === streamId)!;
  const root = site.folders?.root || (await drive.folder(site.name));
  const id = await drive.folder(`${stream.no}. ${stream.title}`.replace(/[\\/]/g, ' '), root);
  await on(site.id, me, state, (s) => {
    s.folders = { root, streams: { ...(s.folders?.streams ?? {}), [streamId]: id } };
  });
  return id;
}

// Start an upload. The project team uploads; the client's people open and download.
export async function beginUpload(siteId: string, me: User, state: State, raw: Record<string, unknown>) {
  if (!drive.driveOn) throw new Refused('File storage is not connected yet. An admin adds the Google Drive keys first.');
  const { site, seat } = await siteFor(siteId, me, state);
  if (!works(seat)) throw new Refused('Only the project team can add files.');
  const name = safeName(raw.name);
  if (name.length < 1) throw new Refused('That file has no name.');
  const size = Number(raw.size);
  if (!Number.isInteger(size) || size < 1) throw new Refused('That file is empty.');
  if (size > drive.MAX_FILE) throw new Refused(`Files can be up to ${sizeText(drive.MAX_FILE)}. ${name} is ${sizeText(size)}.`);
  const task = raw.taskId ? site.tasks.find((t) => t.id === raw.taskId) : undefined;
  if (raw.taskId && !task) throw new Refused('That task no longer exists.');
  const [kind, placeId] = String(raw.where ?? '').split(':');
  const act = task ? site.acts.find((a) => a.id === task.actId) : kind === 'a' ? site.acts.find((a) => a.id === placeId) : undefined;
  const stream = site.streams.find((s) => s.id === (task?.streamId ?? act?.streamId ?? (kind === 's' ? placeId : '')));
  if (!stream) throw new Refused('Choose the work stream or activity the file belongs to.');
  if ((site.files?.length ?? 0) >= 5000) throw new Refused('This project has reached 5,000 files.');
  if ((site.pending ?? []).filter((p) => p.byId === me.id && Date.now() - p.at < 36e5).length >= 20) throw new Refused('You have many uploads under way. Let them finish first.');
  const type = clean(raw.type, 100) || 'application/octet-stream';
  const parent = await folderFor(site, me, state, stream.id);
  const session = await drive.begin(name, type, size, parent);
  const up: Pending = { id: newId(), session, name, type, size, streamId: stream.id, actId: act?.id ?? '', taskId: task?.id ?? '', byId: me.id, at: Date.now() };
  await on(siteId, me, state, (s) => {
    s.pending = [...(s.pending ?? []).filter((p) => Date.now() - p.at < 864e5), up]; // uploads abandoned for a day are forgotten
  });
  return { id: up.id, chunk: drive.CHUNK };
}
// One piece of the file. Drive says where the next piece starts, or that the file is complete.
export async function sendPiece(siteId: string, me: User, state: State, upId: string, start: number, bytes: Buffer) {
  const { site } = await siteFor(siteId, me, state);
  const up = site.pending?.find((p) => p.id === upId && p.byId === me.id);
  if (!up) throw new Refused('That upload is no longer open. Start it again.');
  const last = start + bytes.length === up.size;
  if (!Number.isInteger(start) || start < 0 || !bytes.length || bytes.length > drive.CHUNK || start + bytes.length > up.size || (!last && bytes.length % 262144 !== 0)) throw new Refused('That piece of the file does not fit the upload.');
  const sent = await drive.send(up.session, bytes, start, up.size);
  if (!sent.done) return { done: false as const, next: sent.next };
  const file: SFile = { id: newId(), driveId: sent.id, link: sent.link, name: up.name, type: up.type, size: up.size, streamId: up.streamId, actId: up.actId, taskId: up.taskId, byId: me.id, at: Date.now() };
  await on(siteId, me, state, (s) => {
    s.pending = (s.pending ?? []).filter((p) => p.id !== up.id);
    s.files = [...(s.files ?? []), file];
    note(s, me, `Added the file ${file.name}.`);
  });
  return { done: true as const, id: file.id };
}
export async function fileFor(siteId: string, me: User, state: State, fileId: string) {
  const { site, seat } = await siteFor(siteId, me, state);
  const file = site.files?.find((f) => f.id === fileId);
  // The client's people get a file only once the team has shared it with them.
  if (!file || (seat === 'client' && !file.shared)) throw new Refused('That file is no longer here.');
  return file;
}
// The lead, an admin, or the person who added it. The file goes to the shared drive's bin, not away for good.
export async function removeFile(siteId: string, me: User, state: State, fileId: string) {
  const { site, seat } = await siteFor(siteId, me, state);
  const file = site.files?.find((f) => f.id === fileId);
  if (!file) throw new Refused('That file is no longer here.');
  if (!runs(seat) && !(works(seat) && file.byId === me.id)) throw new Refused('Only the person who added the file, the project lead or an admin can remove it.');
  await drive.trash(file.driveId);
  await on(siteId, me, state, (s) => {
    s.files = (s.files ?? []).filter((f) => f.id !== fileId);
    note(s, me, `Removed the file ${file.name}.`);
  });
  return file;
}
export const filesOf = (site: Site, seat: string) => (site.files ?? []).filter((f) => seat !== 'client' || f.shared);
export const shareFile = (siteId: string, me: User, state: State, fileId: string, shared: boolean) => on(siteId, me, state, (site, seat) => {
  const file = site.files?.find((f) => f.id === fileId);
  if (!file) throw new Refused('That file is no longer here.');
  if (!runs(seat) && !(works(seat) && file.byId === me.id)) throw new Refused('Only the person who added the file, the project lead or an admin can share it.');
  file.shared = shared;
  note(site, me, `${shared ? 'Shared' : 'Stopped sharing'} the file ${file.name} with the client.`);
  return file;
});
export async function driveStatus(): Promise<{ ok: boolean; text: string }> {
  if (!drive.driveOn) return { ok: false, text: 'Not connected: GOOGLE_DRIVE_KEY and GOOGLE_DRIVE_ID are not both set.' };
  try {
    return { ok: true, text: `Connected to the shared drive “${await drive.check()}”.` };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : 'Google Drive could not be reached.' };
  }
}
