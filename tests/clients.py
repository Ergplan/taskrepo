# The Clients page and its menu tab (localhost only, generated test values).
import json, os, sys
from playwright.sync_api import sync_playwright
base = os.environ['BASE']; who = json.load(open('/tmp/seed.json')); s = json.load(open(os.environ['DATA_DIR'] + '/state.json'))
fails = 0; total = 0
def check(name, ok, detail=''):
    global fails, total
    total += 1; fails += 0 if ok else 1
    print(('PASS  ' if ok else 'FAIL  ') + name + ('' if ok else f'  {detail}'), flush=True)
names = set([f['name'] for f in s['folders']] + [t['project'] for t in s['tasks'] if t['project']] + ['Celebrations'])
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1366, 'height': 900})
    pg.goto(base + '/login'); pg.fill('[name=email]', who['email']); pg.fill('[name=password]', who['password'])
    pg.click('button:has-text("Sign in")'); pg.wait_for_url(base + '/')
    tab = pg.locator('.side .nav a', has_text='Clients')
    check('K01 the left menu has a Clients tab', tab.count() == 1)
    tab.click(); pg.wait_for_url(base + '/clients')
    check('K02 the tab is marked as the current page', pg.locator('.side .nav a[aria-current=page]').inner_text().strip().startswith('Clients'))
    cards = pg.locator('.clientcard')
    check('K03 one card per client', cards.count() == len(names), (cards.count(), len(names)))
    h = next(c for c in cards.all() if c.locator('.cc-head b').inner_text() == 'Haldiram')
    want = sum(1 for t in s['tasks'] if t['project'] == 'Haldiram' and t['status'] == 'open')
    check('K04 open count is right', h.locator('.cc-nums strong').first.inner_text() == str(want))
    h.click(); pg.wait_for_url('**project=Haldiram**')
    check('K05 a card opens the client folder', pg.locator('.top h1').inner_text() == 'Haldiram')
    pg.goto(base + '/clients'); pg.click("summary:has-text('+ New client')")
    pg.locator('.newclient [name=name]').fill('Spark Minda Test'); pg.locator('.newclient button:has-text("Add client")').click()
    pg.wait_for_url('**project=Spark**')
    pg.goto(base + '/clients')
    check('K06 + New client works from the Clients page', pg.locator('.clientcard', has_text='Spark Minda Test').count() == 1)
    pg.screenshot(path='/tmp/clients.png', full_page=False)
    def state(): return json.load(open(os.environ['DATA_DIR'] + '/state.json'))
    def card(name): return pg.locator('.clientcards > li', has=pg.locator('.cc-head b', has_text=name)).first
    # edit from the Clients page
    c = card('Spark Minda Test'); c.locator('summary', has_text='Edit').click()
    c.locator('[name=rename]').fill('Spark Minda'); c.locator('button', has_text='Save client').click()
    pg.wait_for_url('**/clients?done=**')
    check('K08 Edit renames a client and stays on the Clients page', pg.locator('.cc-head b', has_text='Spark Minda').count() == 1 and 'Renamed' in pg.locator('.notice').inner_text())
    check('K09 Celebrations has no Delete', card('Celebrations').locator('summary', has_text='Delete client').count() == 0)
    # delete, moving the tasks to another client
    pg.goto(base + '/clients')
    brpl = [t['id'] for t in state()['tasks'] if t['project'] == 'BRPL']
    c = card('BRPL'); c.locator('summary', has_text='Delete client').click()
    c.locator('[name=fate][value=move]').check(); c.locator('[name=moveto]').select_option('SAEL')
    c.locator('button', has_text='Delete client').click()
    check('K10 deleting asks for the confirm tick first', pg.url.endswith('/clients') and pg.locator('.notice').count() == 0)
    c.locator('[name=sure]').check(); c.locator('button', has_text='Delete client').click(); pg.wait_for_selector('.notice:has-text("deleted")')
    st = state()
    check('K11 delete with move: client gone, its tasks under the chosen client', not any(f['name'] == 'BRPL' for f in st['folders']) and all(t['project'] == 'SAEL' for t in st['tasks'] if t['id'] in brpl) and len(brpl) > 0, pg.locator('.notice').inner_text())
    check('K12 the client is gone from the left menu too', pg.locator('.side .shelf a[data-client="BRPL"]').count() == 0)
    # delete, moving tasks to General
    pg.goto(base + '/clients')
    mb = [t['id'] for t in state()['tasks'] if t['project'] == 'Moon Beverages']
    c = card('Moon Beverages'); c.locator('summary', has_text='Delete client').click(); c.locator('[name=sure]').check()
    c.locator('button', has_text='Delete client').click(); pg.wait_for_selector('.notice:has-text("deleted")')
    check('K13 delete with General: tasks kept with no client', all(t['project'] == '' for t in state()['tasks'] if t['id'] in mb) and len(mb) > 0)
    # admin deletes a client with its tasks
    pg.goto(base + '/clients')
    it = [t['id'] for t in state()['tasks'] if t['project'] == 'internal']
    c = card('internal'); c.locator('summary', has_text='Delete client').click()
    c.locator('[name=fate][value=delete]').check(); c.locator('[name=sure]').check(); c.locator('button', has_text='Delete client').click(); pg.wait_for_selector('.notice:has-text("deleted")')
    check('K14 an admin can delete a client with its tasks', not any(t['id'] in it for t in state()['tasks']) and 'deleted' in pg.locator('.notice').inner_text())
    # inside a folder
    pg.goto(base + '/?project=Haldiram')
    check('K15 a client folder has Edit client and Delete client', pg.locator('summary', has_text='Edit client').count() == 1 and pg.locator('summary', has_text='Delete client').count() == 1)
    # the task views in the left menu cover every client
    check('K16 inside a client no task view is marked', pg.locator('.seg.views a[aria-current=page]').count() == 0)
    pg.locator('.seg.views a', has_text='All open').click(); pg.wait_for_url(base + '/')
    n = int(pg.locator('.seg.views a', has_text='All open').locator('span').inner_text())
    check('K17 All open leaves the client and lists every open task', pg.locator('.top h1').inner_text() != 'Haldiram' and n == sum(1 for t in state()['tasks'] if t['status'] == 'open'))
    check('K18 All open is marked there', 'All open' in pg.locator('.seg.views a[aria-current=page]').inner_text())
    ph = b.new_context(viewport={'width': 390, 'height': 840}, is_mobile=True, has_touch=True).new_page()
    ph.goto(base + '/login'); ph.fill('[name=email]', who['email']); ph.fill('[name=password]', who['password']); ph.click('button:has-text("Sign in")'); ph.wait_for_url(base + '/')
    ph.goto(base + '/clients')
    check('K07 no sideways scroll on a phone', ph.evaluate('document.documentElement.scrollWidth') <= 392)
    b.close()
print(f'{total} of {total} passed' if not fails else f'{fails} of {total} FAILED'); sys.exit(1 if fails else 0)
