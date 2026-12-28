# The Tutorial page: the film in chapters, served to signed-in team members only, with the narration spoken through
# OpenAI's API. Here a stand-in on this machine (tests/mockvoice.mjs) plays OpenAI; nothing leaves this machine.
# Start the app with OPENAI_API_KEY=test-voice-key VOICE_API_URL=http://127.0.0.1:3555.
import json, os, re, secrets, urllib.request
from playwright.sync_api import sync_playwright
BASE = os.environ['BASE']; who = json.load(open('/tmp/seed.json')); MOCK = 'http://127.0.0.1:3555'
T = json.load(open('/home/claude/tasks-app/lib/tutorial.json'))['chapters']
fails = 0; total = 0
def check(name, ok, detail=''):
    global fails, total
    total += 1; fails += 0 if ok else 1
    print(('PASS  ' if ok else 'FAIL  ') + name + ('' if ok else f'  {str(detail)[:400]}'), flush=True)
def seen(): return json.load(urllib.request.urlopen(MOCK + '/__state'))
def mode(**m): urllib.request.urlopen(urllib.request.Request(MOCK + '/__mode', data=json.dumps(m).encode(), method='POST')).read()
def settle(pg): pg.wait_for_load_state('networkidle')
open_ch = [c for c in T if not c['admin']]; adm = [c for c in T if c['admin']]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required'])
    def login(email, pw, size=(1440, 1000)):
        pg = b.new_context(viewport={'width': size[0], 'height': size[1]}).new_page()
        pg.goto(BASE + '/login'); pg.fill('[name=email]', email); pg.fill('[name=password]', pw); pg.click('button:has-text("Sign in")'); pg.wait_for_url(re.compile(r'/(projects.*)?$')); return pg
    a = login(who['email'], who['password']); errs = []
    a.on('pageerror', lambda e: errs.append(str(e)[:200]))
    a.goto(BASE + '/team'); settle(a); a.click('summary:has-text("Add a person")'); a.fill('form.grid input[name=name]', 'Mira Member'); a.fill('form.grid input[name=email]', 'mira@example.test'); a.click('button:has-text("Add person")'); settle(a)
    link = a.locator('li.task', has_text='mira@example.test').locator('.invite input').input_value(); link = BASE + link[link.index('/invite/'):]; mpw = 'T' + secrets.token_urlsafe(12)
    m = b.new_context(viewport={'width': 1440, 'height': 1000}).new_page(); m.goto(link); m.fill('input[name=password]', mpw); m.fill('input[name=confirm]', mpw); m.click('button:has-text("Save password")'); m.wait_for_url(re.compile(r'/$')); settle(m)
    out = b.new_context().new_page()

    # ---- who can open it
    check('H01 the left menu has a Tutorial link that opens the page', a.locator('.nav a[href="/help"]').count() == 1 and (a.click('.nav a[href="/help"]'), a.wait_for_url(BASE + '/help'), True)[2])
    settle(a)
    check('H02 an admin sees every chapter, with the admin ones marked', a.locator('.tut-chap').count() == len(T) and a.locator('.tut-chap', has_text='admins only').count() == len(adm), a.locator('.tut-chap').count())
    m.goto(BASE + '/help'); settle(m)
    check('H03 a member sees the chapters meant for everyone, and not the admin ones', m.locator('.tut-chap').count() == len(open_ch) and m.locator('.tut-chap', has_text='admins only').count() == 0)
    r = out.goto(BASE + '/help')
    check('H04 signed out, the page goes to sign-in and the film and voice are refused', '/login' in out.url and out.request.get(f"{BASE}/api/help/clip/{T[0]['id']}").status == 401 and out.request.get(f"{BASE}/api/help/voice/{T[0]['id']}/{T[0]['steps'][0]['id']}").status == 401)

    # ---- the film
    c0 = T[0]; u = f"{BASE}/api/help/clip/{c0['id']}"
    r = a.request.get(u); body = r.body()
    check('H05 a chapter is served as an MP4 of the stated size, private, with byte ranges on offer', r.status == 200 and r.headers['content-type'] == 'video/mp4' and len(body) == c0['bytes'] and body[4:8] == b'ftyp' and r.headers.get('accept-ranges') == 'bytes' and 'private' in r.headers['cache-control'])
    r = a.request.get(u, headers={'Range': 'bytes=100-299'})
    check('H06 a byte range gets exactly those bytes', r.status == 206 and r.body() == body[100:300] and r.headers['content-range'] == f"bytes 100-299/{c0['bytes']}", r.headers)
    r2 = a.request.get(u, headers={'Range': 'bytes=-50'}); r3 = a.request.get(u, headers={'Range': f"bytes={c0['bytes'] + 5}-"})
    check('H07 the last bytes can be asked for, and a range past the end is refused', r2.status == 206 and r2.body() == body[-50:] and r3.status == 416)
    check('H08 an unknown chapter is not found, and an admin chapter is refused to a member', a.request.get(f'{BASE}/api/help/clip/../../package').status in (404, 400) and a.request.get(f'{BASE}/api/help/clip/nothing').status == 404 and m.request.get(f"{BASE}/api/help/clip/{adm[0]['id']}").status == 404 and a.request.get(f"{BASE}/api/help/clip/{adm[0]['id']}").status == 200)

    # ---- the voice
    s0 = c0['steps'][0]; v = f"{BASE}/api/help/voice/{c0['id']}/{s0['id']}"
    n0 = seen(); r = a.request.get(v); wav = r.body(); n1 = seen()
    secs = (len(wav) - 44) / 48000
    check('H09 a line is spoken through the Realtime API with the key from the server, and comes back as sound of about the right length', r.status == 200 and r.headers['content-type'] == 'audio/wav' and wav[:4] == b'RIFF' and n1['realtime'] == n0['realtime'] + 1 and n1['badKey'] == 0 and n1['texts'][-1] == s0['say'] and abs(secs - len(s0['say'].split()) / 2.7) < 1.5 and n1['models'][-1] == 'gpt-realtime-2.1-mini', (r.status, n1, secs))
    r = m.request.get(v); n2 = seen()
    check('H10 the same line is not paid for twice: the next person gets the kept sound', r.status == 200 and r.body() == wav and n2['realtime'] == n1['realtime'] and n2['speech'] == n1['speech'])
    check('H11 only lines of the tutorial are spoken: unknown steps are not found, and admin lines are refused to a member', a.request.get(f"{BASE}/api/help/voice/{c0['id']}/nothing").status == 404 and m.request.get(f"{BASE}/api/help/voice/{adm[0]['id']}/{adm[0]['steps'][0]['id']}").status == 404 and seen()['realtime'] == n2['realtime'])
    mode(answerBack=1); s1 = c0['steps'][1]; n = seen(); r = a.request.get(f"{BASE}/api/help/voice/{c0['id']}/{s1['id']}"); n3 = seen()
    check('H12 a voice that answers instead of reading the line is not kept; the line is asked for again, firmly', r.status == 200 and n3['realtime'] == n['realtime'] + 2 and n3['texts'][-1] == s1['say'], n3)
    mode(down='realtime'); s2 = c0['steps'][2]; n = seen(); r = a.request.get(f"{BASE}/api/help/voice/{c0['id']}/{s2['id']}"); n4 = seen()
    check('H13 with the Realtime API out of reach, the Speech API is used instead', r.status == 200 and r.body()[:4] == b'RIFF' and n4['speech'] == n['speech'] + 1 and n4['realtime'] == n['realtime'], n4)
    mode(down='all'); s3 = T[1]['steps'][0]; r = a.request.get(f"{BASE}/api/help/voice/{T[1]['id']}/{s3['id']}")
    check('H14 with both out of reach the answer is a plain refusal, with nothing about the key in it', r.status == 503 and 'test-voice-key' not in r.text() and 'Bearer' not in r.text(), r.text()[:200])

    # ---- the player, voice down: captions only
    a.goto(BASE + '/help'); settle(a); a.locator('.tut-chap').nth(1).click()
    a.wait_for_function("document.querySelector('.tut-note')?.innerText.includes('captions only')", timeout=20000)
    a.wait_for_function("document.querySelector('.tut-screen video').currentTime > 1", timeout=20000)
    check('H15 when the voice cannot be reached the film still plays, and says it is showing captions only', 'Step 1 of' in a.inner_text('.tut-say') and T[1]['steps'][0]['say'] in a.inner_text('.tut-say') and a.locator('button:has-text("Voice off")').is_disabled())

    # ---- the player, voice working
    mode(fast=1); a.goto(BASE + '/help'); settle(a)
    check('H16 the page opens on the first chapter, not playing, with its first line as the caption', a.locator('.tut-chap[aria-current]').count() == 1 and c0['title'] in a.inner_text('.tut-chap[aria-current]') and a.locator('.tut-big').count() == 1 and s0['say'] in a.inner_text('.tut-say') and a.evaluate("document.querySelector('.tut-screen video').paused"))
    asked = []; a.on('request', lambda q: '/api/help/voice/' in q.url and asked.append(q.url.rsplit('/', 2)[-2] + '/' + q.url.rsplit('/', 1)[-1]))
    a.click('.tut-big')
    a.wait_for_function("document.querySelector('.tut-screen video').currentTime > 0.5", timeout=20000)
    check('H17 Play starts the film and asks for the first line\'s voice', f"{c0['id']}/{s0['id']}" in asked and a.locator('button:has-text("Pause")').count() == 1 and a.locator('.tut-big').count() == 0, asked)
    a.wait_for_function(f"document.querySelector('.tut-say').innerText.includes('Step 2 of')", timeout=60000)
    check('H18 the caption and the voice move on to the second step when the film reaches it', c0['steps'][1]['say'] in a.inner_text('.tut-say') and f"{c0['id']}/{c0['steps'][1]['id']}" in asked and a.locator('.tut-seg[aria-current]').get_attribute('aria-label').startswith('Step 2'), asked)
    a.click('button:has-text("Pause")'); t1 = a.evaluate("document.querySelector('.tut-screen video').currentTime"); a.wait_for_timeout(700); t2 = a.evaluate("document.querySelector('.tut-screen video').currentTime")
    check('H19 Pause stops the film and the voice', t2 == t1 and a.evaluate("document.querySelector('.tut audio').paused") and a.locator('button:has-text("Play")').count() >= 1, (t1, t2))
    last = len(c0['steps']) - 1; a.locator('.tut-seg').nth(last).click(); a.wait_for_timeout(500)
    tt = a.evaluate("document.querySelector('.tut-screen video').currentTime")
    check('H20 a step on the bar jumps the film and the caption to that step', abs(tt - c0['steps'][last]['from']) < 2.5 and c0['steps'][last]['say'] in a.inner_text('.tut-say'), (tt, c0['steps'][last]['from']))
    a.wait_for_function(f"document.querySelector('.tut-chap[aria-current]')?.innerText.includes({json.dumps(T[1]['title'])})", timeout=90000)
    a.wait_for_function("document.querySelector('.tut-screen video').currentTime > 0.5 && !document.querySelector('.tut-screen video').paused", timeout=30000)
    check('H21 at the end of a chapter the next one starts by itself', T[1]['steps'][0]['say'] in a.inner_text('.tut-say') and f"/api/help/clip/{T[1]['id']}" in a.evaluate("document.querySelector('.tut-screen video').src"))
    a.click('button:has-text("Voice on")'); a.wait_for_timeout(300)
    check('H22 the voice can be turned off, and the film carries on with captions', a.locator('button:has-text("Voice off")').count() == 1 and a.evaluate("document.querySelector('.tut audio').paused") and not a.evaluate("document.querySelector('.tut-screen video').paused"))

    # ---- the film waits for a slow voice
    mode(); a.goto(BASE + '/help'); settle(a); a.locator('.tut-chap').nth(3).click()
    c3 = T[3]; a.wait_for_function("document.querySelector('.tut-screen video').currentTime > 0.5", timeout=30000)
    a.wait_for_function(f"document.querySelector('.tut-say').innerText.includes('Step 2 of')", timeout=90000)
    held = a.evaluate("document.querySelector('.tut-screen video').currentTime")
    check('H23 the film never runs ahead of the voice: step 2 starts only once line 1 has been said', held >= c3['steps'][1]['from'] - 0.3 and held < c3['steps'][1]['from'] + 1.5, (held, c3['steps'][1]['from']))

    # ---- phone
    ph = login('mira@example.test', mpw, (390, 844)); ph.goto(BASE + '/help'); settle(ph)
    over = ph.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')
    small = ph.evaluate("[...document.querySelectorAll('.tut button')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 40).map(e => e.className + ':' + Math.round(e.getBoundingClientRect().height))")
    vb = ph.locator('.tut-screen').bounding_box(); lb = ph.locator('.tut-list').bounding_box()
    check('H24 on a phone the film comes first, nothing runs off the side, and every button is big enough to tap', over <= 1 and not small and vb['y'] < lb['y'] and vb['width'] > 340, (over, small))
    check('H25 no script errors on any page opened', not errs, errs)
    b.close()
print(f'{total - fails}/{total} checks passed' if not fails else f'{fails} of {total} checks FAILED')
