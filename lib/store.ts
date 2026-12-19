import { BlobPreconditionFailedError, get, put } from '@vercel/blob';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

// Data lives as JSON documents in a private Vercel Blob store.
// Every write is conditional on the version that was read, so two people
// saving at the same moment can never overwrite each other.
export const usingBlob = !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
const dir = path.join(process.cwd(), '.data');
const sha = (text: string) => createHash('sha1').update(text).digest('hex');
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
let fileTurn: Promise<unknown> = Promise.resolve();

export class Conflict extends Error {}
export type Doc<T> = { data: T; etag: string | null };
export const stats = { reads: 0, writes: 0, conflicts: 0 };

// The version tag must be the stored one. A download that was compressed on the way carries a
// "weak" tag (W/"..."), which a conditional save rejects, so ask for the document uncompressed
// and drop the weak marker if one still arrives.
const stored = (etag: string) => etag.replace(/^W\//, '');

// `have` is the copy already held: the local file store returns it as it is when nothing changed.
export async function readDoc<T>(name: string, empty: () => T, have?: Doc<T> | null): Promise<Doc<T>> {
  stats.reads++;
  if (process.env.STORE_DEBUG) console.log(`store read ${name}`);
  if (usingBlob) {
    const found = await get(`db/${name}.json`, { access: 'private', useCache: false, headers: { 'accept-encoding': 'identity' } });
    if (!found) return { data: empty(), etag: null };
    if (found.statusCode !== 200 || !found.stream) throw new Error(`Storage answered ${found.statusCode} for ${name}.`);
    return { data: JSON.parse(await new Response(found.stream).text()) as T, etag: stored(found.blob.etag) };
  }
  if (process.env.VERCEL) throw new Error('Storage is not connected to this project.');
  let text: string;
  try {
    text = await fs.readFile(path.join(dir, `${name}.json`), 'utf8');
  } catch {
    return { data: empty(), etag: null };
  }
  if (have?.etag === sha(text)) return have;
  return { data: JSON.parse(text) as T, etag: sha(text) };
}

// Saves only if storage still holds version `etag` (null means "must not exist yet"). Returns the new version.
export async function writeDoc<T>(name: string, data: T, etag: string | null): Promise<string> {
  const body = JSON.stringify(data);
  stats.writes++;
  if (process.env.STORE_DEBUG) console.log(`store write ${name}`);
  if (usingBlob) {
    try {
      const saved = await put(`db/${name}.json`, body, {
        access: 'private',
        contentType: 'application/json',
        addRandomSuffix: false,
        ...(etag ? { allowOverwrite: true, ifMatch: etag } : {}),
      });
      return stored(saved.etag);
    } catch (e) {
      if (e instanceof BlobPreconditionFailedError || !etag) {
        stats.conflicts++;
        await pause(250); // let storage settle before the caller reads again and retries
        throw new Conflict(String(e));
      }
      throw e;
    }
  }
  // Local file store: one save at a time, so the version check and the write cannot interleave.
  // A lock folder keeps other server processes on the same folder out while this one checks and writes, like Blob's
  // conditional write does; writing a temporary file and renaming it means a reader never sees half a file.
  const saving = fileTurn.then(async () => {
    await fs.mkdir(dir, { recursive: true });
    const lock = path.join(dir, `${name}.lock`);
    for (let tries = 0; ; tries++) {
      try {
        await fs.mkdir(lock);
        break;
      } catch {
        if (tries > 200) await fs.rm(lock, { recursive: true, force: true }); // a process died holding it
        await pause(10);
      }
    }
    try {
      const current = await readDoc<T>(name, () => data);
      if (current.etag !== etag) {
        stats.conflicts++;
        throw new Conflict('changed on disk');
      }
      const temp = path.join(dir, `${name}.${process.pid}.tmp`);
      await fs.writeFile(temp, body);
      await fs.rename(temp, path.join(dir, `${name}.json`));
      return sha(body);
    } finally {
      await fs.rm(lock, { recursive: true, force: true });
    }
  });
  fileTurn = saving.catch(() => {});
  return saving;
}
