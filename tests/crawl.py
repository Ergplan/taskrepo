# Click audit on a local copy: as an admin, a member and a Haldiram guest, open every page the app links to, open every
# menu, press every plain button, then send every form empty to see that the server answers with a message, never a
# crash. Localhost only; test values are generated here.
import json, os, re, secrets, sys
from urllib.parse import urlsplit, parse_qsl, urlencode
from playwright.sync_api import sync_playwright
BASE = os.environ['BASE']; who = json.load(open('/tmp/seed.json'))
problems = []; stats = {}
LOG = open('/tmp/crawl.progress', 'w')
def say(*a): print(*a, file=LOG, flush=True)
def bad(role, where, what): problems.append(f'{role:6} {where[:70]:70} {what[:200]}'); say('PROBLEM', role, where, what[:200])
CRASH = ['That did not go through', 'Application error', 'Internal Server Error', 'This page could not be found']

def norm(href):
    u = urlsplit(href)
    q = urlencode(sorted((k, v) for k, v in parse_qsl(u.query) if k not in ('done', 'error')))
    return u.path + ('?' + q if q else '')

def watch(page, role, sink):
    page.on('pageerror', lambda e: sink.append(('script error', str(e)[:160])))
    page.on('console', lambda m: sink.append(('console error', m.text[:160])) if m.type == 'error' and 'favicon' not in m.text and 'Failed to load resource' not in m.text else None)
    def resp(r):
        if r.status >= 400 and not r.url.endswith('/favicon.ico'): sink.append((f'HTTP {r.status}', r.url.replace(BASE, '')[:120]))
    page.on('response', resp)

def shape(url):
    u = urlsplit(url); return u.path.split('/')[1] + ('/…' if u.path.count('/') > 1 else '') + '?' + ','.join(sorted(k for k, _ in parse_qsl(u.query)))

def crawl(ctx, role, starts, cap=130):
    page = ctx.new_page(); sink = []; watch(page, role, sink)
    seen = set(); queue = [norm(s) for s in starts]; per_path = {}; firsts = []; files = set(); n = 0; opened = 0; pressed = 0
    while queue and n < cap:
        url = queue.pop(0)
        if url in seen: continue
        seen.add(url); path = shape(url)
        per_path[path] = per_path.get(path, 0) + 1
        if per_path[path] > 3: continue
        if per_path[path] == 1: firsts.append(url)
        del sink[:]
        say(role, 'open', url)
        try: r = page.goto(BASE + url, wait_until='load', timeout=20000); page.wait_for_timeout(350)
        except Exception as e: bad(role, url, f'did not load: {str(e)[:80]}'); continue
        n += 1
        if not r or r.status != 200: bad(role, url, f'page answered {r.status if r else "nothing"}'); continue
        body = page.inner_text('body')
        for c in CRASH:
            if c in body: bad(role, url, f'shows "{c}"')
        if len(body.strip()) < 40: bad(role, url, 'page is almost empty')
        broken = page.evaluate("() => [...document.images].filter(i => i.complete && !i.naturalWidth).map(i => i.src)")
        for b_ in broken: bad(role, url, f'broken image {b_.replace(BASE, "")}')
        dead = page.evaluate("() => [...document.querySelectorAll('a')].filter(a => !a.getAttribute('href') || a.getAttribute('href') === '#').map(a => a.innerText.trim().slice(0, 40))")
        for d in dead: bad(role, url, f'link goes nowhere: "{d}"')
        # buttons that are not in a form and have no type=button can never do anything
        lost = page.evaluate("() => [...document.querySelectorAll('button')].filter(b => !b.form && b.type === 'submit').map(b => b.innerText.trim().slice(0, 40))")
        for d in lost: bad(role, url, f'button outside any form: "{d}"')
        for a in page.evaluate("() => [...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href'))"):
            if not a.startswith('/') or a.startswith('//'): continue
            if a.startswith('/api/'): files.add(a); continue
            if a not in seen and norm(a) not in seen: queue.append(norm(a))
        # first visit of each page: open every menu and press every plain button
        if per_path[path] == 1:
            res = page.evaluate("""() => { let ok = 0, stuck = []; for (const s of document.querySelectorAll('summary')) { const d = s.parentElement; if (!s.offsetParent) continue; const was = d.open; s.click(); if (d.open === was) stuck.push(s.innerText.trim().slice(0, 30)); else ok++; } return { ok, stuck }; }""")
            opened += res['ok']
            for label in res['stuck']: bad(role, url, f'menu did not open: "{label}"')
            # every plain button (not a form's own): pressed in the page itself, so one that throws shows as a script error
            pressed += page.evaluate("""() => { let n = 0; for (const b of document.querySelectorAll('button[type=button]')) { if (b.offsetParent && !/Try again/.test(b.innerText)) { b.click(); n++; } } return n; }""")
            page.wait_for_timeout(200)
        for kind, text in sink: bad(role, url, f'{kind}: {text}')
    for f in sorted(files)[:40]:
        r = ctx.request.get(BASE + f)
        if r.status != 200: bad(role, f, f'download answered {r.status}')
    stats[role] = {'pages': n, 'menus opened': opened, 'buttons pressed': pressed, 'downloads': min(len(files), 40)}
    stats[role]['kinds of page'] = len(firsts)
    page.close(); return firsts

def fuzz(ctx, role, paths):
    page = ctx.new_page(); sink = []; watch(page, role, sink); sent = 0; done = set()
    for path in paths:
        if re.search(r'/invite/|/login|/setup', path): continue
        say(role, 'forms on', path)
        page.goto(BASE + path, wait_until='load'); page.wait_for_timeout(300)
        forms = page.evaluate("""() => [...document.querySelectorAll('form')].map((f, i) => ({ i, get: (f.getAttribute('method') || '').toLowerCase() === 'get', label: (f.querySelector('button:not([type=button])')?.textContent || f.querySelector('button:not([type=button])')?.getAttribute('aria-label') || '').trim().slice(0, 40) }))""")
        for f in forms:
            key = (urlsplit(path).path, f['label'])
            if f['get'] or not f['label'] or key in done or 'Sign out' in f['label'] or 'Log out' in f['label']: continue
            done.add(key); del sink[:]
            page.goto(BASE + path, wait_until='load'); page.wait_for_timeout(250)
            ok = page.evaluate("""(label) => { const f = [...document.querySelectorAll('form')].find(f => (f.querySelector('button:not([type=button])')?.textContent || f.querySelector('button:not([type=button])')?.getAttribute('aria-label') || '').trim().slice(0, 40) === label);
                if (!f) return false; f.noValidate = true; f.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]), textarea').forEach(e => { e.value = ''; });
                f.requestSubmit(f.querySelector('button:not([type=button])')); return true; }""", f['label'])
            if not ok: continue
            sent += 1; say(role, 'sent empty:', f['label'])
            page.wait_for_timeout(1300)
            try: page.wait_for_load_state('load', timeout=8000)
            except Exception: pass
            body = page.inner_text('body')
            for c in CRASH[:3]:
                if c in body: bad(role, path, f'empty "{f["label"]}" form crashed: shows "{c}"')
            for kind, text in sink:
                if kind.startswith('HTTP 5') or kind == 'script error': bad(role, path, f'empty "{f["label"]}" form: {kind}: {text}')
    stats[role]['forms sent empty'] = sent
    page.close()

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    def signin(email, pw, where='/login'):
        ctx = b.new_context(viewport={'width': 1366, 'height': 900}); pg = ctx.new_page()
        pg.goto(BASE + where); pg.fill('[name=email]', email); pg.fill('[name=password]', pw); pg.click('button:has-text("Sign in")'); pg.wait_for_load_state('networkidle'); pg.close(); return ctx
    admin = signin(who['email'], who['password'])
    a = admin.new_page()
    # a proposal, so its pages exist
    a.goto(BASE + '/proposals/new'); a.select_option('[name=project]', 'Haldiram')
    for i in range(min(3, a.locator('[name=block]').count())): a.locator('[name=block]').nth(i).check()
    a.click('button:has-text("Make the proposal")'); a.wait_for_url(re.compile(r'/proposals/[0-9a-f]'))
    # a tagged task
    a.goto(BASE + '/?layout=list'); c = a.locator('li.task').first; c.locator('summary', has_text='Tag teammates').click(); c.locator('.tagpick input').nth(1).check(); c.locator('button:has-text("Save tags")').click(); a.wait_for_load_state('networkidle')
    # a member with a password of their own
    a.goto(BASE + '/team'); a.click('summary:has-text("Add a person")'); a.fill('form:has(button:has-text("Add person")) [name=name]', 'Mira Member'); a.fill('form:has(button:has-text("Add person")) [name=email]', 'mira@example.test'); a.click('button:has-text("Add person")'); a.wait_for_load_state('networkidle')
    link = a.locator('li.task', has_text='mira@example.test').locator('.invite input').input_value(); link = link[link.index('/invite/'):]
    mpw = secrets.token_urlsafe(10); mc = b.new_context(viewport={'width': 1366, 'height': 900}); m = mc.new_page(); m.goto(BASE + link); m.fill('[name=password]', mpw); m.fill('[name=confirm]', mpw); m.click('button:has-text("Save password")'); m.wait_for_load_state('networkidle'); m.close()
    a.goto(BASE + '/'); a.locator('summary', has_text='Assign a task').click(); f = a.locator('form:has(button:has-text("Assign task"))'); f.locator('[name=title]').fill('Check the open access bill'); f.locator('[name=assigneeId]').select_option(label='Mira Member'); f.locator('[name=project]').select_option('Haldiram'); f.locator('button:has-text("Assign task")').click(); a.wait_for_load_state('networkidle')
    # a Haldiram guest
    guest = None
    a.goto(BASE + '/haldiram'); a.wait_for_load_state('networkidle')
    if a.locator('.hxrail a:has-text("People")').count():
        a.click('.hxrail a:has-text("People")'); a.wait_for_selector('.hxpeople'); a.click('summary:has-text("+ Add someone from Haldiram")')
        a.fill('.hxpeople input[name=name]', 'Rohit Haldiram'); a.fill('.hxpeople input[name=email]', 'rohit@haldiram.test'); a.click('.hxpeople button:has-text("Add person")'); a.wait_for_load_state('networkidle')
        glink = a.locator('.plist .invite input').first.input_value(); gpw = secrets.token_urlsafe(10)
        gc = b.new_context(viewport={'width': 1366, 'height': 900}); g = gc.new_page(); g.goto(BASE + '/invite/' + glink.split('/invite/')[1]); g.fill('[name=password]', gpw); g.fill('[name=confirm]', gpw); g.click('button:has-text("Save password")'); g.wait_for_load_state('networkidle'); g.close(); guest = gc
    else: bad('setup', '/haldiram', 'People tab not found, guest not made')
    a.close()
    starts = ['/', '/clients', '/activity', '/messages', '/agent', '/proposals', '/team', '/account', '/access', '/haldiram', '/proposals/blocks', '/proposals/letterheads', '/?view=tagged', '/?view=closed', '/?layout=list']
    pa = crawl(admin, 'admin', starts); pm = crawl(mc, 'member', starts)
    pgst = crawl(guest, 'guest', ['/haldiram', '/', '/team', '/clients', '/proposals', '/account']) if guest else []
    # signed out: every page must lead to sign-in, not show data
    out = b.new_context(); o = out.new_page()
    for path in ['/', '/clients', '/team', '/proposals', '/messages', '/agent', '/activity', '/access', '/account', '/haldiram', '/api/export', '/api/haldiram/export']:
        r = o.goto(BASE + path); txt = o.inner_text('body') if r and 'text/html' in (r.headers.get('content-type') or '') else ''
        if not ('/login' in o.url or (r and r.status in (401, 403, 404))): bad('nobody', path, f'open without signing in (status {r.status if r else "?"}, at {o.url.replace(BASE, "")})')
    if guest: fuzz(guest, 'guest', pgst)
    fuzz(mc, 'member', pm); fuzz(admin, 'admin', pa)
    b.close()
for role, s in stats.items(): print(f'{role:7}', ', '.join(f'{v} {k}' for k, v in s.items()))
seen = []; [seen.append(x) for x in problems if x not in seen]
for x in seen: print('PROBLEM', x)
print(f'{len(seen)} problems' if seen else 'no problems found'); sys.exit(1 if seen else 0)
