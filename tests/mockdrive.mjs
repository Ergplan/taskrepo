// A stand-in for Google's sign-in and Drive, for local tests only. It makes its own service-account key (written to
// /tmp/drive-key.json for the app under test), checks every signed sign-in and every bearer token, and keeps files in memory.
import { createHash, createVerify, generateKeyPairSync, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { writeFileSync } from 'node:fs';

const PORT = 3444, BASE = `http://127.0.0.1:${PORT}`, DRIVE = 'testdrive';
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
writeFileSync('/tmp/drive-key.json', JSON.stringify({ type: 'service_account', client_email: 'tasks-app@test.iam.gserviceaccount.com', private_key: privateKey, token_uri: 'https://oauth2.googleapis.com/token' }));
const tokens = new Set(), files = new Map(), sessions = new Map(), calls = [];
let down = false; // set by a test to make Drive fail
const id = () => randomBytes(8).toString('hex');
const body = (req) => new Promise((r) => { const parts = []; req.on('data', (c) => parts.push(c)); req.on('end', () => r(Buffer.concat(parts))); });
const json = (res, status, o, headers = {}) => res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(o));
const err = (res, status, message) => json(res, status, { error: { code: status, message } });

createServer(async (req, res) => {
  const url = new URL(req.url, BASE), p = url.pathname, q = url.searchParams;
  const raw = await body(req);
  if (p === '/__state') return json(res, 200, { files: [...files.values()].map((f) => ({ id: f.id, name: f.name, parents: f.parents, folder: f.folder, trashed: f.trashed, size: f.bytes?.length ?? 0, sha: f.bytes ? createHash('sha256').update(f.bytes).digest('hex') : '' })), calls, sessions: sessions.size });
  if (p === '/__down') { down = q.get('on') === '1'; return json(res, 200, { down }); }
  if (p === '/token') {
    const a = new URLSearchParams(raw.toString()).get('assertion') ?? '';
    const [h, c, s] = a.split('.');
    const claim = JSON.parse(Buffer.from(c ?? '', 'base64url').toString() || '{}');
    const good = h && c && s && createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, Buffer.from(s, 'base64url')) && claim.scope === 'https://www.googleapis.com/auth/drive' && claim.aud === 'https://oauth2.googleapis.com/token' && claim.exp > Date.now() / 1000;
    if (!good) return json(res, 400, { error: 'invalid_grant', error_description: 'Invalid JWT Signature.' });
    const t = id(); tokens.add(t);
    return json(res, 200, { access_token: t, expires_in: 3600, token_type: 'Bearer' });
  }
  if (p.startsWith('/upload/session/')) { // the bytes of one upload; the address itself is the key, as with Google
    const s = sessions.get(p.split('/').pop());
    if (!s) return err(res, 404, 'Upload session not found');
    const m = /bytes (\d+)-(\d+)\/(\d+)/.exec(req.headers['content-range'] ?? '');
    if (!m || +m[3] !== s.size || +m[1] !== s.got || +m[2] - +m[1] + 1 !== raw.length) return err(res, 400, `Invalid request: bad range ${req.headers['content-range']} at ${s.got}`);
    const last = +m[2] + 1 === s.size;
    if (!last && raw.length % 262144 !== 0) return err(res, 400, 'Invalid request: chunk is not a multiple of 256 KiB');
    s.parts.push(raw); s.got += raw.length; calls.push(`chunk ${raw.length}`);
    if (!last) return res.writeHead(308, { range: `bytes=0-${s.got - 1}`, 'content-length': '0' }).end();
    const f = { id: id(), name: s.name, parents: s.parents, folder: false, trashed: false, bytes: Buffer.concat(s.parts), type: s.type };
    files.set(f.id, f); sessions.delete(p.split('/').pop());
    return json(res, 200, { id: f.id, name: f.name, size: String(f.bytes.length), webViewLink: `https://drive.google.com/file/d/${f.id}/view` });
  }
  if (!tokens.has((req.headers.authorization ?? '').replace('Bearer ', ''))) return err(res, 401, 'Invalid Credentials');
  if (down) return err(res, 503, 'Backend Error');
  calls.push(`${req.method} ${p}`);
  if (p === `/drive/v3/drives/${DRIVE}`) return json(res, 200, { id: DRIVE, name: 'jouleWise Projects (test)' });
  if (p.startsWith('/drive/v3/drives/')) return err(res, 404, 'Shared drive not found');
  if (p === '/drive/v3/files' && req.method === 'GET') {
    const m = /name = '((?:[^'\\]|\\.)*)' and '([^']+)' in parents/.exec(q.get('q') ?? '');
    if (!m || q.get('supportsAllDrives') !== 'true' || q.get('driveId') !== DRIVE) return err(res, 400, 'Invalid query');
    const name = m[1].replace(/\\(.)/g, '$1');
    return json(res, 200, { files: [...files.values()].filter((f) => f.folder && !f.trashed && f.name === name && f.parents[0] === m[2]).map((f) => ({ id: f.id, name: f.name })) });
  }
  if (p === '/drive/v3/files' && req.method === 'POST') {
    const o = JSON.parse(raw.toString());
    if (q.get('supportsAllDrives') !== 'true' || o.mimeType !== 'application/vnd.google-apps.folder' || !(o.parents?.[0] === DRIVE || files.get(o.parents?.[0])?.folder)) return err(res, 404, 'File not found: parent');
    const f = { id: id(), name: o.name, parents: o.parents, folder: true, trashed: false };
    files.set(f.id, f);
    return json(res, 200, { id: f.id });
  }
  if (p === '/upload/drive/v3/files' && req.method === 'POST') {
    const o = JSON.parse(raw.toString());
    if (q.get('uploadType') !== 'resumable' || q.get('supportsAllDrives') !== 'true' || !files.get(o.parents?.[0])?.folder) return err(res, 404, 'File not found: parent');
    const sid = id();
    sessions.set(sid, { name: o.name, parents: o.parents, size: +req.headers['x-upload-content-length'], type: req.headers['x-upload-content-type'], got: 0, parts: [] });
    return res.writeHead(200, { location: `${BASE}/upload/session/${sid}`, 'content-length': '0' }).end();
  }
  const one = /^\/drive\/v3\/files\/([0-9a-f]+)$/.exec(p);
  const f = one && files.get(one[1]);
  if (!f || f.trashed) return err(res, 404, 'File not found');
  if (req.method === 'PATCH') { f.trashed = !!JSON.parse(raw.toString()).trashed; return json(res, 200, { id: f.id }); }
  if (req.method === 'GET' && q.get('alt') === 'media') {
    const m = /bytes=(\d+)-(\d+)/.exec(req.headers.range ?? '');
    const from = m ? +m[1] : 0, to = m ? Math.min(+m[2], f.bytes.length - 1) : f.bytes.length - 1;
    return res.writeHead(m ? 206 : 200, { 'content-type': f.type, 'content-range': `bytes ${from}-${to}/${f.bytes.length}` }).end(f.bytes.subarray(from, to + 1));
  }
  return err(res, 400, 'Unsupported');
}).listen(PORT, '127.0.0.1', () => console.log('mock drive ready'));
