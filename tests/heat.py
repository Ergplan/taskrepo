# Team map checks on a seeded local copy (localhost only). Spreads the seeded finishes over past days first.
import json, os, random, sys
from playwright.sync_api import sync_playwright
base = os.environ['BASE']; who = json.load(open('/tmp/seed.json')); path = os.environ['DATA_DIR'] + '/state.json'
fails = 0; total = 0
def check(name, ok, detail=''):
    global fails, total
    total += 1; fails += 0 if ok else 1
    print(('PASS  ' if ok else 'FAIL  ') + name + ('' if ok else f'  {detail}'), flush=True)

import time
s = json.load(open(path)); random.seed(4)
now = int(time.time() * 1000)
def day_of(ms): return time.strftime('%Y-%m-%d', time.gmtime(ms / 1000 + 5.5 * 3600))
today = day_of(now)
# Spread open tasks over due dates: some overdue, most in the next two weeks, a few later or with none.
for t in s['tasks']:
    if t['status'] != 'open': continue
    k = random.randint(-5, 20)
    t['due'] = '' if k > 18 else day_of(now + k * 864e5)
json.dump(s, open(path, 'w'))
users = {u['id']: u['name'] for u in s['users']}
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1366, 'height': 900})
    pg.goto(base + '/login'); pg.fill('[name=email]', who['email']); pg.fill('[name=password]', who['password'])
    pg.click('button:has-text("Sign in")'); pg.wait_for_url(base + '/')
    pg.wait_for_timeout(11000)  # let the 10 s memo expire so the spread finishes show
    pg.goto(base + '/')
    th = pg.locator('.teamheat')
    check('H01 admins see the two-week map', th.count() == 1 and 'next two weeks' in th.locator('h2').inner_text())
    rows = th.locator('.trow:not(.tmonths)')
    check('H02 one row per active person', rows.count() == sum(1 for u in s['users'] if u['active']), rows.count())
    check('H03 each row has an overdue cell and 14 days from today', all(r.locator('.tc').count() == 15 for r in rows.all()) and th.locator('.tmonths i').nth(1).inner_text().startswith('Today'))
    # a filled day: the callout lists exactly the open tasks due that day for that person
    r0 = rows.first
    name0 = r0.locator('.tname b').inner_text()
    pid = next(u['id'] for u in s['users'] if u['name'] == name0)
    cells = r0.locator('.tc')
    idx = next(i for i in range(1, 15) if cells.nth(i).evaluate('e => e.tagName') == 'A')
    cell = cells.nth(idx); cell.scroll_into_view_if_needed(); cell.hover()
    co = cell.locator('.callout')
    check('H04 hovering a day shows the callout', co.is_visible())
    want_day = day_of(now + (idx - 1) * 864e5)
    want = sorted(t['title'] for t in s['tasks'] if t['status'] == 'open' and t['assigneeId'] == pid and t['due'] == want_day)
    got = sorted(x.inner_text() for x in co.locator('li:not(.more) > span').all())
    check('H05 the callout lists the open tasks due that day', got == sorted(want)[:6] or (len(want) > 6 and len(got) == 6), (got, want))
    check('H06 the number on the bar is the count', cell.locator('em').inner_text() == str(len(want)))
    box = co.bounding_box()
    check('H07 the callout stays on screen', box and box['x'] >= 0 and box['x'] + box['width'] <= 1366, box)
    late = [t['title'] for t in s['tasks'] if t['status'] == 'open' and t['assigneeId'] == pid and t['due'] and t['due'] < today]
    lc = cells.first; lc.hover()
    check('H08 the overdue cell lists what is overdue', (str(len(late)) + ' overdue' in lc.locator('.callout b').inner_text()) if late else 'nothing overdue' in lc.locator('.callout b').inner_text())
    lb = cells.nth(14); lb.hover(); bb = lb.locator('.callout').bounding_box()
    check('H09 callouts at the right edge stay on screen', bb and bb['x'] + bb['width'] <= 1366, bb)
    pg.screenshot(path='/tmp/heat-hover.png', clip={'x': 272, 'y': max(0, (box or {'y': 400})['y'] - 260), 'width': 1094, 'height': 600})
    cell.focus()
    check('H10 keyboard focus shows the callout too', cell.locator('.callout').is_visible())
    cell.click(); pg.wait_for_url('**person=**'); pg.wait_for_selector('#tasks')
    check('H11 clicking opens that person\'s open tasks', 'person=' + pid in pg.url)
    pg.goto(base + '/?project=Haldiram')
    check('H12 inside a client the map shows that client only', 'Haldiram' in pg.locator('.teamheat h2').inner_text())
    # members do not see it
    m = b.new_page()
    link = None
    pg.goto(base + '/team')
    for a in pg.locator('input[readonly]').all():
        v = a.input_value()
        if '/invite/' in v: link = v[v.index('/invite/'):]; break
    m.goto(base + link); m.fill('[name=password]', 'memberpw1'); m.fill('[name=confirm]', 'memberpw1'); m.click('button:has-text("Save password")'); m.wait_for_url(base + '/')
    check('H13 members do not see the team map', m.locator('.teamheat').count() == 0 and m.locator('.finishes').count() == 1)
    ph = b.new_context(viewport={'width': 390, 'height': 840}, is_mobile=True, has_touch=True).new_page()
    ph.goto(base + '/login'); ph.fill('[name=email]', who['email']); ph.fill('[name=password]', who['password']); ph.click('button:has-text("Sign in")'); ph.wait_for_url(base + '/')
    r0 = ph.locator('.teamheat .trow:not(.tmonths)').first
    vis = r0.evaluate("r => [...r.querySelectorAll('.tc')].filter(c => getComputedStyle(c).display !== 'none').length")
    check('H14 a phone shows the overdue cell and all 14 days', vis == 15, vis)
    check('H15 and no sideways scroll', ph.evaluate('document.documentElement.scrollWidth') <= 392)
    ph.locator('.teamheat').scroll_into_view_if_needed(); ph.locator('.teamheat').screenshot(path='/tmp/heat-phone.png')
    pg.goto(base + '/'); pg.locator('.teamheat').screenshot(path='/tmp/heat-desk.png')
    b.close()
print(f'{total} of {total} passed' if not fails else f'{fails} of {total} FAILED')
sys.exit(1 if fails else 0)
