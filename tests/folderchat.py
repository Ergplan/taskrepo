# The client's chat inside its folder page (localhost only, local Postgres, generated test values).
import json, os, sys, urllib.parse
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
    pg.goto(base + '/login'); pg.fill('[name=email]', who['email']); pg.fill('[name=password]', who['password'])
    pg.click('button:has-text("Sign in")'); pg.wait_for_url(base + '/')
    check('F01 the home page has no folder chat', pg.locator('.folderchat').count() == 0)
    pg.goto(base + '/?project=Haldiram')
    fc = pg.locator('.folderchat')
    check('F02 the client page shows its chat', fc.count() == 1 and 'Haldiram chat' in fc.locator('h2').inner_text())
    fin = pg.locator('.finishes').bounding_box(); cb = fc.bounding_box()
    check('F03 the chat sits beside the on-time card', abs(fin['y'] - cb['y']) < 4 and cb['x'] > fin['x'] + fin['width'] - 4, (fin, cb))
    check('F04 no list of other conversations in the folder', fc.locator('.rooms').count() == 0)
    fc.locator('.compose-row textarea').fill('Sent from inside the Haldiram folder'); pg.keyboard.press('Enter')
    fc.locator('.lines >> text=Sent from inside the Haldiram folder').wait_for()
    check('F05 a message sent in the folder shows there', True)
    pg.goto(base + '/messages?c=' + urllib.parse.quote('c:Haldiram'))
    pg.wait_for_selector('.lines >> text=Sent from inside the Haldiram folder')
    check('F06 and in the Haldiram channel under Messages', True)
    pg.goto(base + '/?project=Haldiram')
    check('F07 Open in Messages goes to the channel', 'messages?c=c%3AHaldiram' in pg.locator('.folderchat .room-top a').get_attribute('href'))
    pg.locator('.duo.stats').screenshot(path='/tmp/folderchat.png')
    ph = b.new_context(viewport={'width': 390, 'height': 840}, is_mobile=True, has_touch=True).new_page()
    ph.goto(base + '/login'); ph.fill('[name=email]', who['email']); ph.fill('[name=password]', who['password']); ph.click('button:has-text("Sign in")'); ph.wait_for_url(base + '/')
    ph.goto(base + '/?project=Haldiram')
    check('F08 on a phone the chat is there and usable', ph.locator('.folderchat .compose-row textarea').is_visible())
    check('F09 no sideways scroll on a phone', ph.evaluate('document.documentElement.scrollWidth') <= 392)
    b.close()
print(f'{total} of {total} passed' if not fails else f'{fails} of {total} FAILED'); sys.exit(1 if fails else 0)
