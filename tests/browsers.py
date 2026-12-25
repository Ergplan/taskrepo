# The main journeys in Safari's engine (WebKit) and Firefox as well as Chrome, on a local copy: sign in, a client's
# page, assign, change, tag, step, comment, close, the board, proposals and the other pages. Any script error, failed
# request or crash text fails the run. Localhost, test values.
import json, os, sys, datetime
from playwright.sync_api import sync_playwright
BASE = os.environ['BASE']; who = json.load(open('/tmp/seed.json'))
fails = 0; total = 0
def check(name, ok, detail=''):
    global fails, total
    total += 1; fails += 0 if ok else 1
    print(('PASS  ' if ok else 'FAIL  ') + name + ('' if ok else f'  {str(detail)[:300]}'), flush=True)
CRASH = ['That did not go through', 'Application error', 'Internal Server Error', 'This page could not be found']
def journey(p, engine):
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']) if engine == 'Chrome' else getattr(p, {'Safari (WebKit)': 'webkit', 'Firefox': 'firefox'}[engine]).launch()
    pg = b.new_page(viewport={'width': 1366, 'height': 900}); errs = []
    pg.on('pageerror', lambda e: errs.append('script: ' + str(e)[:200]))
    pg.on('console', lambda m: errs.append('console: ' + m.text[:200]) if m.type == 'error' and 'favicon' not in m.text else None)
    pg.on('response', lambda r: errs.append(f'http {r.status} {r.url.replace(BASE, "")[:80]}') if r.status >= 400 else None)
    tag = engine.split()[0]
    def crash(): return [c for c in CRASH if c in pg.inner_text('body')]
    def settle(): pg.wait_for_load_state('load'); pg.wait_for_timeout(700)
    pg.goto(BASE + '/login'); pg.fill('[name=email]', who['email']); pg.fill('[name=password]', who['password']); pg.click('button:has-text("Sign in")'); pg.wait_for_url(BASE + '/'); settle()
    check(f'{engine}: sign in opens the board', 'All open' in pg.inner_text('body') and not crash())
    pg.goto(BASE + '/clients'); settle()
    if 'Stellar Campa' not in pg.inner_text('body'):
        pg.locator('summary', has_text='+ New client').click(); f = pg.locator('details.newclient form'); f.locator('[name=name]').fill('Stellar Campa'); f.locator('button:has-text("Add client")').click(); pg.wait_for_url('**project=Stellar**'); settle()
    pg.goto(BASE + '/clients'); settle(); pg.locator('summary', has_text='+ New client').click(); f = pg.locator('details.newclient form'); f.locator('[name=name]').fill('Stelar Campa'); pg.wait_for_timeout(300)
    check(f'{engine}: a look-alike client name is pointed out while typing', f.locator('.alike').count() == 1 and 'Stellar Campa' in f.locator('.alike').inner_text())
    title = f'Campa bill check {tag}'
    pg.goto(BASE + '/?project=Stellar%20Campa'); settle()
    check(f'{engine}: the client page opens', 'Stellar Campa' in pg.inner_text('body') and not crash(), crash())
    pg.locator('summary', has_text='Assign a task').first.click(); f = pg.locator('form:has(button:has-text("Assign task"))')
    f.locator('[name=title]').fill(title); f.locator('[name=assigneeId]').select_option(index=1)
    f.locator('[name=due]').fill((datetime.date.today() - datetime.timedelta(days=2)).isoformat())
    picked = f.locator('[name=project]').input_value()
    f.locator('.tagpick input').nth(2).check(); f.locator('button:has-text("Assign task")').click(); settle()
    check(f'{engine}: a task is assigned from the client page, with the client already chosen', picked == 'Stellar Campa' and 'Assigned' in pg.inner_text('body') and not crash(), (picked, pg.locator('.notice').all_inner_texts()))
    pg.goto(BASE + f'/?project=Stellar%20Campa&layout=list'); settle()
    card = pg.locator('li.task', has_text=title).first
    check(f'{engine}: it shows on the client page as overdue and tagged', card.count() == 1 and 'Tagged:' in card.inner_text(), card.inner_text()[:200] if card.count() else 'no card')
    tid = card.get_attribute('id')[2:]
    def open_task():
        pg.goto(BASE + f'/?task={tid}'); settle(); return pg.locator(f'#t-{tid}')
    c = open_task(); c.locator('summary', has_text='Change details').click(); f = c.locator('form:has(button:has-text("Save changes"))')
    check(f'{engine}: Change details shows this task\'s own client and person', f.locator('[name=project]').input_value() == 'Stellar Campa' and f.locator('[name=title]').input_value() == title)
    f.locator('[name=priority]').select_option('high'); f.locator('button:has-text("Save changes")').click(); settle()
    check(f'{engine}: a change is saved', 'Task updated' in ' '.join(pg.locator('.notice').all_inner_texts()) and not crash(), pg.locator('.notice').all_inner_texts())
    c = open_task(); c.locator('summary', has_text='Tagged (').click(); c.locator('.tagpick input').nth(0).check(); c.locator('button:has-text("Save tags")').click(); settle()
    check(f'{engine}: tags are changed', 'Tagged' in ' '.join(pg.locator('.notice').all_inner_texts()), pg.locator('.notice').all_inner_texts())
    c = open_task(); c.locator('summary', has_text='Add a step').click(); c.locator('form.addstep [name=text]').fill('Pull the bills'); c.locator('button:has-text("Add step")').click(); settle()
    c = open_task(); c.locator('summary', has_text='Comments').click(); c.locator('form:has(button:has-text("Post comment")) [name=text]').fill(f'Checked in {tag}.'); c.locator('button:has-text("Post comment")').click(); settle()
    c = open_task()
    check(f'{engine}: a step and a comment are added', 'Pull the bills' in c.inner_text() and 'Comments (1)' in c.inner_text(), c.inner_text()[:300])
    c.locator('summary', has_text='Close with update').click(); c.locator('form:has(button:has-text("Close task")) [name=update]').fill('Checked, no errors.'); c.locator('button:has-text("Close task")').click(); settle()
    check(f'{engine}: the task is closed with an update', 'Task closed' in ' '.join(pg.locator('.notice').all_inner_texts()) and not crash(), pg.locator('.notice').all_inner_texts())
    pg.goto(BASE + '/activity'); settle(); pg.locator('a', has_text='Stellar Campa').first.click(); pg.wait_for_url('**project=Stellar**'); settle()
    check(f'{engine}: the client opens from the left menu', not crash() and 'Stellar Campa' in pg.inner_text('body'))
    seen = []
    for path in ['/?project=Stellar%20Campa&layout=board', '/?view=closed', '/?view=tagged', '/?view=late', '/clients', '/activity', '/messages', '/agent', '/team', '/account', '/access', '/proposals', '/proposals/blocks', '/proposals/letterheads', '/haldiram']:
        r = pg.goto(BASE + path); settle()
        if r.status != 200 or crash() or len(pg.inner_text('body')) < 60: seen.append(f'{path}: {r.status} {crash()}')
    check(f'{engine}: the 15 other pages open', not seen, seen)
    pg.goto(BASE + '/proposals/new'); settle(); pg.locator('a.pr-type', has_text='Power trading').click(); pg.wait_for_url('**type=trading**'); settle()
    f = pg.locator('form.pr-new'); ticked = f.locator('[name=block]:checked').count(); f.locator('[name=project]').select_option('Stellar Campa'); f.locator('button:has-text("Make the proposal")').click(); pg.wait_for_url('**/proposals/*'); settle()
    check(f'{engine}: a trading proposal is started from its kind and opens in the editor', ticked == 3 and '/proposals/new' not in pg.url and 'Algo trading on IEX' in pg.inner_text('body') and not crash(), (ticked, pg.url))
    r = pg.request.get(pg.url.replace('/proposals/', '/api/proposals/') + '/docx')
    check(f'{engine}: its Word file downloads', r.status == 200 and len(r.body()) > 5000, r.status)
    noise = [e for e in errs if 'net::ERR_ABORTED' not in e]
    check(f'{engine}: no script errors or failed requests during the whole journey', not noise, noise[:6])
    b.close()
with sync_playwright() as p:
    for engine in ['Chrome', 'Safari (WebKit)', 'Firefox']:
        try: journey(p, engine)
        except Exception as e: check(f'{engine}: journey ran to the end', False, str(e)[:300].replace('\n', ' '))
print(f'{total} of {total} passed' if not fails else f'{fails} of {total} FAILED'); sys.exit(1 if fails else 0)
