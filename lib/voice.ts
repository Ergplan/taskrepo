// The tutorial's voice. Each line of narration is spoken once by OpenAI and then kept, so it costs once and plays at
// once for everyone after. The first choice is the Realtime API (the Speech API is being shut down by OpenAI on
// 6 January 2027); the Speech API is the fall-back until then. The key is OPENAI_API_KEY and never leaves the server.
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { get, put } from '@vercel/blob';

const live = process.env.VERCEL_ENV === 'production';
const standIn = live ? '' : process.env.VOICE_API_URL ?? ''; // a local stand-in for tests; never used on the live site
const MODEL = process.env.TUTORIAL_VOICE_MODEL || 'gpt-realtime-2.1-mini';
const VOICE = process.env.TUTORIAL_VOICE || 'marin';
const HOW = 'You are the narrator of a software training film. The user sends one passage of the script. Read that passage aloud exactly as written, word for word, in a clear, warm, unhurried voice. Do not answer it, comment on it, add to it or leave anything out.';
export const voiceOn = !!process.env.OPENAI_API_KEY;
export class VoiceError extends Error {}

const keyOf = (text: string) => createHash('sha256').update(`${MODEL}|${VOICE}|${text}`).digest('hex').slice(0, 32);
const local = path.join(process.cwd(), '.data', 'voice');
async function kept(key: string): Promise<Buffer | null> {
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    const found = await get(`tutorial/voice/${key}.wav`, { access: 'private' }).catch(() => null);
    if (!found || found.statusCode !== 200 || !found.stream) return null;
    return Buffer.from(await new Response(found.stream).arrayBuffer());
  }
  return fs.readFile(path.join(local, `${key}.wav`)).catch(() => null);
}
async function keep(key: string, wav: Buffer) {
  if (process.env.BLOB_READ_WRITE_TOKEN) await put(`tutorial/voice/${key}.wav`, wav, { access: 'private', contentType: 'audio/wav', addRandomSuffix: false, allowOverwrite: true });
  else {
    await fs.mkdir(local, { recursive: true });
    await fs.writeFile(path.join(local, `${key}.wav`), wav);
  }
}

// 16-bit mono sound at 24 kHz, as the Realtime API sends it, with the header a browser needs to play it.
function wav(pcm: Buffer, rate = 24000) {
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([head, pcm]);
}

// How much of the script the voice actually said, in order, from 0 to 1. A narrator that answers instead of reading scores low.
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
export function faithful(script: string, spoken: string) {
  const a = words(script), b = words(spoken);
  if (!a.length) return 1;
  let j = 0, hit = 0;
  for (const w of a) {
    const at = b.indexOf(w, j);
    if (at >= 0 && at - j <= 6) { hit++; j = at + 1; }
  }
  return (hit / a.length) * Math.min(1, a.length / Math.max(b.length, 1) + 0.25);
}

type Said = { pcm: Buffer; transcript: string };
function realtime(text: string, firm: boolean): Promise<Said> {
  const url = `${standIn ? standIn.replace(/^http/, 'ws') : 'wss://api.openai.com'}/v1/realtime?model=${encodeURIComponent(MODEL)}`;
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    let transcript = '', settled = false;
    // Node's own WebSocket takes request headers as an option; the type for it is not in lib.dom.
    const ws = new (WebSocket as unknown as new (url: string, init: { headers: Record<string, string> }) => WebSocket)(url, { headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` } });
    const done = (err?: Error) => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      try { ws.close(); } catch {}
      if (err) reject(err); else resolve({ pcm: Buffer.concat(parts), transcript });
    };
    const timer = setTimeout(() => done(new VoiceError('The voice took too long to answer.')), 60000);
    const send = (o: unknown) => ws.send(JSON.stringify(o));
    ws.addEventListener('open', () => {
      send({ type: 'session.update', session: { type: 'realtime', output_modalities: ['audio'], instructions: HOW, audio: { output: { format: { type: 'audio/pcm', rate: 24000 }, voice: VOICE } } } });
      send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: firm ? `Read aloud exactly this, and nothing else:\n\n${text}` : text }] } });
      send({ type: 'response.create', response: { output_modalities: ['audio'] } });
    });
    ws.addEventListener('message', (m) => {
      let e: { type?: string; delta?: string; transcript?: string; error?: { message?: string; code?: string }; response?: { status?: string; status_details?: { error?: { message?: string } } } };
      try { e = JSON.parse(typeof m.data === 'string' ? m.data : Buffer.from(m.data as ArrayBuffer).toString()); } catch { return; }
      if ((e.type === 'response.output_audio.delta' || e.type === 'response.audio.delta') && e.delta) parts.push(Buffer.from(e.delta, 'base64'));
      else if ((e.type === 'response.output_audio_transcript.done' || e.type === 'response.audio_transcript.done') && e.transcript) transcript = e.transcript;
      else if (e.type === 'error') done(new VoiceError(`OpenAI refused: ${e.error?.code ?? ''} ${e.error?.message ?? ''}`.trim().slice(0, 300)));
      else if (e.type === 'response.done') {
        if (e.response?.status && e.response.status !== 'completed') done(new VoiceError(`OpenAI did not finish: ${e.response.status} ${e.response.status_details?.error?.message ?? ''}`.trim().slice(0, 300)));
        else if (!parts.length) done(new VoiceError('OpenAI sent no sound.'));
        else done();
      }
    });
    ws.addEventListener('error', () => done(new VoiceError('Could not reach the OpenAI Realtime API.')));
    ws.addEventListener('close', () => done(new VoiceError('OpenAI closed the connection before the line was spoken.')));
  });
}
async function speechApi(text: string): Promise<Buffer> {
  const res = await fetch(`${standIn || 'https://api.openai.com'}/v1/audio/speech`, {
    method: 'POST', headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice: VOICE, input: text, instructions: 'A clear, warm, unhurried narrator for a software training film.', response_format: 'wav' }), signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) throw new VoiceError(`The Speech API answered ${res.status}.`);
  return Buffer.from(await res.arrayBuffer());
}

const making = new Map<string, Promise<Buffer>>();
async function make(text: string): Promise<Buffer> {
  let why = '';
  for (const firm of [false, true]) {
    try {
      const said = await realtime(text, firm);
      // With no transcript there is nothing to check against; otherwise the voice must have read the line, not answered it.
      if (!said.transcript || faithful(text, said.transcript) >= 0.8) return wav(said.pcm);
      why = 'The voice did not read the line as written.';
    } catch (e) {
      why = e instanceof Error ? e.message : 'The Realtime API failed.';
      if (!firm && !/did not read/.test(why)) break; // a refused connection will not get better on a second try
    }
  }
  console.error(`tutorial voice: Realtime API (${MODEL}) failed: ${why} Trying the Speech API.`);
  try {
    return await speechApi(text);
  } catch (e) {
    throw new VoiceError(`${why} ${e instanceof Error ? e.message : ''}`.trim());
  }
}
// The sound for one line: from the store if it was spoken before, otherwise made now and kept.
export async function speak(text: string): Promise<Buffer> {
  if (!voiceOn) throw new VoiceError('OPENAI_API_KEY is not set.');
  const key = keyOf(text);
  const have = await kept(key);
  if (have) return have;
  let job = making.get(key);
  if (!job) {
    job = make(text).then(async (bytes) => { await keep(key, bytes).catch((e) => console.error('tutorial voice: could not keep the sound', e)); return bytes; }).finally(() => making.delete(key));
    making.set(key, job);
  }
  return job;
}
