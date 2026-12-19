# Task bug game: it appears, talks about a task, can be dragged to the bin for points, respects the 20 s gap, can be turned off.
import json, os, sys, time
from playwright.sync_api import sync_playwright
base = os.environ['BASE']; who = json.load(open('/tmp/seed.json')); fails = 0
def check(label, ok, extra=''):
    global fails
    fails += 0 if ok else 1
    print(('PASS  ' if ok else 'FAIL  ') + label + ('' if ok else '  ' + str(extra)))
def catch(pg):
    for _ in range(200):
        el = pg.locator('.taskbug')
        if el.count() and el.evaluate('e => e.style.opacity') == '1':
            box = el.bounding_box()
            if box and 0 < box['x'] < 1200 and 0 < box['y'] < 820:
                pg.mouse.move(box['x'] + 22, box['y'] + 22); pg.mouse.down()
                if pg.locator('.taskbug.held').count():
                    b = pg.locator('.bugbin').bounding_box()
                    pg.mouse.move(b['x'] + 20, b['y'] + 20, steps=6); pg.mouse.up(); return True
                pg.mouse.up()
        pg.wait_for_timeout(40)
    return False
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1280, 'height': 860}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(base + '/login'); pg.fill('[name=email]', who['email']); pg.fill('[name=password]', who['password']); pg.click("button:has-text('Sign in')"); pg.wait_for_url(base + '/')
    pg.wait_for_timeout(800)
    check('B01 the bug is on the page and moving', pg.locator('.taskbug').count() == 1)
    pg.wait_for_selector('.bugsay', timeout=6000)
    check('B02 it says which task it is crawling on', 'crawling on' in pg.locator('.bugsay').inner_text(), pg.locator('.bugsay').inner_text())
    check('B03 Asha has an overdue task, so the bug is in stealth', 'hiding' in pg.locator('.bugbin').inner_text())
    check('B04 the bug can be dragged into the bin', catch(pg))
    pg.wait_for_selector('.bugtoast', timeout=5000)
    t = pg.locator('.bugtoast').inner_text()
    check('B05 a stealth catch scores 20 points', 'You have 20 bug points' in t, t)
    check('B06 the bug goes away after it is caught', pg.locator('.taskbug').count() == 0)
    pg.reload(); pg.wait_for_timeout(600)
    check('B07 points are kept', pg.locator('.bugbin strong').inner_text() == '20')
    check('B08 a second catch within 20 s does not count', catch(pg) and 'once every 20 seconds' in pg.locator('.bugtoast').inner_text(timeout=5000))
    pg.locator('.bugbin summary').click()
    check('B09 Asha is on the top catchers list', 'Asha Verma, 20' in pg.locator('.bugmenu').inner_text())
    pg.reload(); pg.wait_for_timeout(500)
    pg.locator('.bugbin summary').click(); pg.locator('.bugmenu button').click(); pg.reload(); pg.wait_for_timeout(500)
    check('B10 the bug can be turned off and stays off', pg.locator('.taskbug').count() == 0 and 'off' in pg.locator('.bugbin').inner_text())
    check('B11 no script errors', not errs, errs)
    b.close()
print('\nAll checks passed' if not fails else f'\n{fails} FAILED')
