# A chat page left open with nobody at it stops asking the server, so the database can sleep (localhost, test values).
import json, os, sys
from playwright.sync_api import sync_playwright
base = os.environ['BASE']; who = json.load(open('/tmp/seed.json'))
fails = 0; total = 0
def check(name, ok, detail=''):
    global fails, total
    total += 1; fails += 0 if ok else 1
    print(('PASS  ' if ok else 'FAIL  ') + name + ('' if ok else f'  {detail}'), flush=True)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1366, 'height': 900})
    calls = []
    pg.on('request', lambda r: calls.append(r.url) if '/api/chat' in r.url else None)
    pg.clock.install()
    pg.goto(base + '/login'); pg.fill('[name=email]', who['email']); pg.fill('[name=password]', who['password'])
    pg.click('button:has-text("Sign in")'); pg.wait_for_url(base + '/')
    pg.goto(base + '/?project=Haldiram'); pg.wait_for_selector('.folderchat')
    calls.clear(); pg.clock.run_for(20000); pg.wait_for_timeout(500)
    n = len(calls); check('I01 while in use the chat checks for new messages (about every 4 s)', 3 <= n <= 7, n)
    pg.clock.run_for(200000); pg.wait_for_timeout(300)
    calls.clear(); pg.clock.run_for(300000); pg.wait_for_timeout(500)
    check('I02 after 3 idle minutes it stops asking the server', len(calls) == 0, len(calls))
    pg.mouse.wheel(0, 50); pg.wait_for_timeout(800)
    check('I03 the next touch catches up at once', len(calls) >= 1, len(calls))
    calls.clear(); pg.clock.run_for(12000); pg.wait_for_timeout(500)
    check('I04 and keeps checking while in use again', len(calls) >= 2, len(calls))
    b.close()
print(f'{total} of {total} passed' if not fails else f'{fails} of {total} FAILED'); sys.exit(1 if fails else 0)
