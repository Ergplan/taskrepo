// A stand-in for OpenAI's voice on this machine (port 3555): the Realtime API over a WebSocket and the Speech API over
// HTTP. It answers with a soft tone as long as the line would take to say, and reports back what it was asked.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
const { WebSocketServer } = createRequire(import.meta.url)('/home/claude/tasks-app/node_modules/next/dist/compiled/ws');
const KEY = 'Bearer test-voice-key';
const seen = { realtime: 0, speech: 0, badKey: 0, texts: [], models: [] };
let mode = {}; // { down: 'realtime' | 'all', answerBack: n, slow: ms }
function tone(text) {
  const secs = Math.min(20, Math.max(0.6, text.split(/\s+/).length / (mode.fast ? 12 : 2.7)));
  const n = Math.floor(secs * 24000), pcm = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) pcm.writeInt16LE(Math.round(900 * Math.sin((2 * Math.PI * 220 * i) / 24000) * Math.min(1, i / 2400, (n - i) / 2400)), i * 2);
  return pcm;
}
function wav(pcm) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(24000, 24); h.writeUInt32LE(48000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
const server = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    if (req.url === '/__state') return res.end(JSON.stringify(seen));
    if (req.url === '/__mode') { mode = JSON.parse(body || '{}'); return res.end('ok'); }
    if (req.url === '/v1/audio/speech' && req.method === 'POST') {
      if (req.headers.authorization !== KEY) { seen.badKey++; res.statusCode = 401; return res.end('{}'); }
      if (mode.down === 'all') { res.statusCode = 500; return res.end('{}'); }
      seen.speech++;
      const j = JSON.parse(body); seen.texts.push(j.input);
      res.setHeader('content-type', 'audio/wav'); return res.end(wav(tone(j.input)));
    }
    res.statusCode = 404; res.end('no');
  });
});
const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  if (!req.url.startsWith('/v1/realtime') || mode.down) return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => {
    const send = (o) => ws.send(JSON.stringify(o));
    if (req.headers.authorization !== KEY) { seen.badKey++; send({ type: 'error', error: { code: 'invalid_api_key', message: 'Incorrect API key provided.' } }); return ws.close(); }
    seen.models.push(new URL(req.url, 'http://x').searchParams.get('model'));
    send({ type: 'session.created', session: {} });
    let text = '', session = null;
    ws.on('message', (raw) => {
      const e = JSON.parse(raw.toString());
      if (e.type === 'session.update') { session = e.session; send({ type: 'session.updated', session }); }
      if (e.type === 'conversation.item.create') text = e.item.content[0].text;
      if (e.type === 'response.create') {
        seen.realtime++;
        const firm = text.startsWith('Read aloud exactly this');
        const line = text.replace(/^Read aloud exactly this, and nothing else:\n\n/, '');
        seen.texts.push(line);
        if (!session || session.audio?.output?.format?.type !== 'audio/pcm' || !session.audio.output.voice || !session.instructions) return send({ type: 'error', error: { code: 'bad_session', message: 'session.update was missing or wrong' } });
        const back = !firm && mode.answerBack > 0; if (back) mode.answerBack--;
        const pcm = tone(line);
        setTimeout(() => {
          for (let i = 0; i < pcm.length; i += 48000) send({ type: 'response.output_audio.delta', delta: pcm.subarray(i, i + 48000).toString('base64') });
          send({ type: 'response.output_audio_transcript.done', transcript: back ? 'Sure, I would be happy to help you with your tasks today. What do you need?' : line });
          send({ type: 'response.output_audio.done' });
          send({ type: 'response.done', response: { status: 'completed' } });
        }, mode.slow ?? 30);
      }
    });
  });
});
server.listen(3555, '127.0.0.1');
