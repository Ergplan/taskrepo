# The recorder behind the in-app tutorial. It drives the whole app in a real browser on a LOCAL copy with made-up people
# and clients, films the screen, and checks every step as it goes, so a run is also an end-to-end test of the workflow.
# It never touches the live site. Chapters and what is said live in tutorial_chapters.py; this file is the machinery.
import asyncio, base64, json, os, re, shutil, subprocess, time
from playwright.async_api import async_playwright

BASE = os.environ['BASE']
OUT = os.environ.get('TUT_OUT', '/tmp/tut')
W, H = 1440, 810

CURSOR = r"""
(() => {
  if (window.__tutCursor) return; window.__tutCursor = true;
  const start = () => {
    const c = document.createElement('div'); c.id = 'tut-cursor';
    c.style.cssText = 'position:fixed;z-index:2147483647;left:0;top:0;width:26px;height:26px;pointer-events:none;transform:translate(-200px,-200px)';
    c.innerHTML = '<svg viewBox="0 0 26 26" width="26" height="26"><path d="M4 2l16 9.5-7.2 1.6L9.6 20z" fill="#0f172a" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    document.documentElement.appendChild(c);
    const put = (x, y) => { c.style.transform = `translate(${x - 3}px,${y - 1}px)`; try { sessionStorage.setItem('tutxy', x + ',' + y); } catch {} };
    try { const s = sessionStorage.getItem('tutxy'); if (s) { const [x, y] = s.split(',').map(Number); put(x, y); } } catch {}
    addEventListener('mousemove', (e) => put(e.clientX, e.clientY), true);
    addEventListener('mousedown', (e) => {
      const r = document.createElement('div');
      r.style.cssText = `position:fixed;z-index:2147483646;left:${e.clientX - 18}px;top:${e.clientY - 18}px;width:36px;height:36px;border-radius:50%;border:3px solid #2563eb;background:rgba(37,99,235,.18);pointer-events:none;transition:transform .45s ease-out,opacity .45s ease-out`;
      document.documentElement.appendChild(r);
      requestAnimationFrame(() => { r.style.transform = 'scale(1.9)'; r.style.opacity = '0'; });
      setTimeout(() => r.remove(), 500);
    }, true);
  };
  if (document.documentElement) start(); else addEventListener('DOMContentLoaded', start);
})();
"""

class Failed(Exception): pass

class Recorder:
    def __init__(self):
        self.frames = []          # (time, path)
        self.chapters = []
        self.cur = None           # chapter being filmed
        self.step = None
        self.results = []         # (chapter, step, ok, detail)
        self.n = 0
        self.xy = (W / 2, H / 2)
        shutil.rmtree(OUT, ignore_errors=True); os.makedirs(OUT + '/frames')

    async def open(self, browser, storage=None):
        self.ctx = await browser.new_context(viewport={'width': W, 'height': H}, device_scale_factor=1, storage_state=storage, accept_downloads=True, locale='en-IN', timezone_id='Asia/Kolkata')
        await self.ctx.add_init_script(CURSOR)
        self.page = await self.ctx.new_page()
        self.page.set_default_timeout(15000)
        self.errors = []
        self.page.on('pageerror', lambda e: self.errors.append(str(e)[:200]))
        self.cdp = await self.ctx.new_cdp_session(self.page)
        self.cdp.on('Page.screencastFrame', lambda p: asyncio.ensure_future(self._frame(p)))
        await self.cdp.send('Page.startScreencast', {'format': 'jpeg', 'quality': 92, 'maxWidth': W, 'maxHeight': H, 'everyNthFrame': 1})

    async def _frame(self, p):
        self.n += 1
        path = f'{OUT}/frames/f{self.n:06d}.jpg'
        with open(path, 'wb') as f: f.write(base64.b64decode(p['data']))
        self.frames.append((time.time(), path))
        try: await self.cdp.send('Page.screencastFrameAck', {'sessionId': p['sessionId']})
        except Exception: pass

    # ---- chapters and steps
    async def begin(self, cid, title, about, admin=False):
        await self.wait(400)
        self.cur = {'id': cid, 'title': title, 'about': about, 'admin': admin, 't0': time.time(), 'steps': []}
        print(f'\n== {title}', flush=True)

    async def say(self, sid, text):
        await self._close_step()
        self.step = {'id': sid, 'say': text, 't0': time.time()}

    async def _close_step(self, ok=True, detail=''):
        s = self.step
        if not s: return
        if ok:
            need = max(2.5, len(s['say'].split()) / 2.7 + 0.6)      # roughly how long the line takes to say
            left = need - (time.time() - s['t0'])
            if left > 0: await self.wait(int(left * 1000))
        s['t1'] = time.time(); self.cur['steps'].append(s); self.step = None
        self.results.append((self.cur['id'], s['id'], ok, detail))
        print(('PASS  ' if ok else 'FAIL  ') + f"{self.cur['id']}/{s['id']}" + ('' if ok else f'  {detail[:300]}'), flush=True)

    async def end(self, ok=True, detail=''):
        await self._close_step(ok, detail)
        c = self.cur; c['t1'] = time.time(); self.chapters.append(c); self.cur = None

    async def run(self, fn):
        try:
            await fn(self)
            if self.cur: await self.end()
        except Exception as e:
            try: await self.page.screenshot(path=f"{OUT}/fail-{self.cur['id'] if self.cur else 'x'}.png")
            except Exception: pass
            if self.cur:
                if not self.step: self.step = {'id': 'after-last-step', 'say': '', 't0': time.time()}
                await self.end(False, f'{type(e).__name__}: {e}')
            else: print('FAIL  outside a chapter', str(e)[:300], flush=True); self.results.append(('?', '?', False, str(e)))

    # ---- acting like a person
    async def wait(self, ms): await self.page.wait_for_timeout(ms)
    def loc(self, target, **kw): return self.page.locator(target, **kw).first if isinstance(target, str) else target
    async def goto(self, path):
        await self.page.goto(BASE + path if path.startswith('/') else path); await self.settle()
    async def settle(self):
        try: await self.page.wait_for_load_state('networkidle', timeout=10000)
        except Exception: pass
        await self.wait(250)
    async def glide(self, x, y, ms=450):
        x0, y0 = self.xy; n = max(6, ms // 22)
        for i in range(1, n + 1):
            k = i / n; k = k * k * (3 - 2 * k)
            await self.page.mouse.move(x0 + (x - x0) * k, y0 + (y - y0) * k); await self.wait(18)
        self.xy = (x, y)
    async def show(self, target, **kw):
        """Bring something into view, gently, and return where its middle is."""
        l = self.loc(target, **kw); await l.wait_for(state='visible')
        box = await l.bounding_box()
        if box['y'] < 70 or box['y'] + min(box['height'], 300) > H - 40:   # works inside the left menu too, which scrolls by itself
            await l.evaluate("e => e.scrollIntoView({ behavior: 'smooth', block: e.getBoundingClientRect().height > 420 ? 'start' : 'center' })"); await self.wait(750)
            box = await l.bounding_box()
        return l, box
    async def point(self, target, pause=500, **kw):
        l, b = await self.show(target, **kw)
        await self.glide(b['x'] + min(b['width'] / 2, 160), b['y'] + min(b['height'] / 2, 60)); await self.wait(pause); return l
    async def click(self, target, after=450, **kw):
        l, b = await self.show(target, **kw)
        x, y = b['x'] + b['width'] / 2, b['y'] + b['height'] / 2
        await self.glide(x, y); await self.wait(160); await self.page.mouse.click(x, y); await self.wait(after); return l
    async def type(self, target, text, delay=28, **kw):
        l = await self.click(target, after=150, **kw)
        await l.fill(''); await l.press_sequentially(text, delay=delay); await self.wait(250); return l
    async def setval(self, target, value, **kw):
        l = await self.point(target, pause=200, **kw); await l.fill(value); await self.wait(300); return l
    async def pick(self, target, label=None, value=None, index=None, **kw):
        l = await self.point(target, pause=250, **kw)
        if label is not None:
            opts = await l.locator('option').all_inner_texts()
            label = next((o for o in opts if o.strip() == label), None) or next(o for o in opts if o.strip().startswith(label))
            await l.select_option(label=label)
        elif value is not None: await l.select_option(value)
        else: await l.select_option(index=index)
        await self.wait(350); return l
    async def scroll(self, top, wait=700):
        await self.page.evaluate(f"window.scrollTo({{ top: {top}, behavior: 'smooth' }})"); await self.wait(wait)
    async def notice(self, text, timeout=15000):
        try: await self.page.locator('.notice', has_text=text).first.wait_for(timeout=timeout)
        except Exception: raise Failed(f'expected the notice “{text}”; the page says: ' + ' | '.join((await self.page.locator('.notice').all_inner_texts())[:3]))
        await self.wait(500)
    async def expect(self, ok, what):
        if not ok: raise Failed(what)
    async def has(self, text, within='body'):
        t = await self.page.locator(within).first.inner_text()
        if text not in t: raise Failed(f'expected to see “{text}” in {within}')

    # ---- the film
    def build(self, media_dir, json_path):
        os.makedirs(media_dir, exist_ok=True)
        fr = sorted(self.frames)
        out = []
        for c in self.chapters:
            inside = [f for f in fr if c['t0'] <= f[0] <= c['t1']]
            before = [f for f in fr if f[0] < c['t0']]
            seq = ([(c['t0'], before[-1][1])] if before else []) + inside
            if not seq: continue
            lines = ['ffconcat version 1.0']
            for i, (t, p) in enumerate(seq):
                nxt = seq[i + 1][0] if i + 1 < len(seq) else c['t1']
                lines += [f"file '{p}'", f'duration {max(nxt - t, 0.001):.4f}']
            lines.append(f"file '{seq[-1][1]}'")
            lst = f"{OUT}/{c['id']}.txt"; open(lst, 'w').write('\n'.join(lines))
            tmp = f"{media_dir}/.{c['id']}.tmp.mp4"; dst = f"{media_dir}/{c['id']}.mp4"
            r = subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lst, '-vf', 'fps=30,format=yuv420p', '-c:v', 'libx264', '-crf', '24', '-preset', 'veryfast', '-g', '60', '-movflags', '+faststart', '-an', tmp])
            if r.returncode != 0: print('ffmpeg failed for', c['id']); continue
            os.replace(tmp, dst)
            dur = float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', dst]).decode().strip())
            out.append({'id': c['id'], 'title': c['title'], 'about': c['about'], 'admin': c['admin'], 'seconds': round(dur, 2), 'bytes': os.path.getsize(dst),
                        'steps': [{'id': s['id'], 'say': s['say'], 'from': round(s['t0'] - c['t0'], 2), 'to': round(min(s['t1'] - c['t0'], dur), 2)} for s in c['steps'] if s['say']]})
        json.dump({'made': time.strftime('%Y-%m-%d'), 'chapters': out}, open(json_path, 'w'), indent=1, ensure_ascii=False)
        return out

async def main():
    import tutorial_chapters as ch
    only = [x for x in os.environ.get('ONLY', '').split(',') if x]
    r = Recorder()
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--hide-scrollbars'])
        who = await ch.setup(b)                      # off camera: the admin, the team, a few clients and tasks
        await r.open(b)
        for fn in ch.CHAPTERS:
            if only and fn.__name__ not in only and fn.__name__ not in ('signin',): continue
            await r.run(lambda rr, fn=fn: fn(rr, who))
        await r.wait(300); await b.close()
    made = r.build(os.environ.get('TUT_MEDIA', OUT + '/media'), os.environ.get('TUT_JSON', OUT + '/tutorial.json'))
    bad = [x for x in r.results if not x[2]]
    print(f"\n{len(made)} chapters, {sum(len(c['steps']) for c in made)} steps filmed, {round(sum(c['seconds'] for c in made) / 60, 1)} minutes, {round(sum(c['bytes'] for c in made) / 1e6, 1)} MB")
    if r.errors: print('script errors on pages:', r.errors[:5])
    print(f'{len(r.results) - len(bad)} of {len(r.results)} steps passed' if not bad and not r.errors else f'{len(bad)} of {len(r.results)} steps FAILED' + (f', {len(r.errors)} script errors' if r.errors else ''))

if __name__ == '__main__': asyncio.run(main())
