// A TCP proxy that holds every chunk for DELAY ms each way, to mimic a far-away database.
import net from 'node:net';
const DELAY = Number(process.env.DELAY ?? 150);
net.createServer((c) => {
  const s = net.connect(5433, '127.0.0.1');
  const pipe = (a, b) => a.on('data', (d) => setTimeout(() => b.write(d), DELAY));
  pipe(c, s); pipe(s, c);
  const end = () => { c.destroy(); s.destroy(); };
  c.on('error', end); s.on('error', end); c.on('close', end); s.on('close', end);
}).listen(5544);
