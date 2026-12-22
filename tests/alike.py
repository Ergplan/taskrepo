# A new client whose name looks like an existing one must be confirmed (localhost, test values).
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
    pg.goto(base + '/login'); pg.fill('[name=email]', who['email']); pg.fill('[name=password]', who['password'])
    pg.click('button:has-text("Sign in")'); pg.wait_for_url(base + '/')
    def new_client(name, tick=False, path='/clients'):
        pg.goto(base + path); pg.locator('summary', has_text='+ New client').click()
        form = pg.locator('details.newclient form'); form.locator('[name=name]').fill(name)
        return form
    form = new_client('Lumax'); form.locator('button:has-text("Add client")').click(); pg.wait_for_url('**project=Lumax**')
    check('A01 a first client is added with no question', 'Lumax added' in pg.content())
    form = new_client('lumex tech')
    hint = form.locator('.alike')
    check('A02 typing a look-alike name points to the existing client', hint.count() == 1 and 'looks like Lumax' in ' '.join(hint.inner_text().split()), hint.inner_text() if hint.count() else 'no hint')
    form.locator('button:has-text("Add client")').click(); pg.wait_for_timeout(600)
    check('A03 it cannot be added until the person says it is different', '/clients' in pg.url and 'lumex tech added' not in pg.content() and form.locator('[name=different]').evaluate('el => !el.checkValidity()'))
    check('A04 the hint offers to open the existing client', hint.locator('a', has_text='Open Lumax').get_attribute('href') == '/?project=Lumax')
    form.locator('[name=different]').check(); form.locator('button:has-text("Add client")').click(); pg.wait_for_url('**project=lumex**')
    check('A05 with the tick it is added as a separate client', 'lumex tech added' in pg.content())
    form = new_client('LUMAX')
    check('A06 the same name in other capitals says it already exists, with no tick offered', 'Lumax is already a client' in ' '.join(form.locator('.alike').inner_text().split()) and form.locator('[name=different]').count() == 0)
    form = new_client('BYPL'); 
    check('A07 a short name one letter from another (BRPL, BYPL) is not questioned', form.locator('.alike').count() == 0)
    form = new_client('Moon Beverage')
    check('A08 a plural or singular of an existing client is questioned', 'Moon Beverages' in form.locator('.alike').inner_text())
    # In the Assign a task form
    pg.goto(base + '/'); pg.locator('summary', has_text='Assign a task').click()
    form = pg.locator('form:has(button:has-text("Assign task"))')
    form.locator('[name=project]').select_option('__new'); form.locator('[name=newClient]').fill('Haldirams Pvt Ltd')
    hint = form.locator('.alike')
    check('A09 the new-task form questions it too', 'looks like Haldiram' in ' '.join(hint.inner_text().split()), hint.inner_text() if hint.count() else 'no hint')
    hint.locator('button', has_text='Use Haldiram').click(); pg.wait_for_timeout(200)
    check('A10 Use Haldiram picks the existing client', form.locator('[name=project]').input_value() == 'Haldiram' and form.locator('[name=newClient]').count() == 0)
    # The server refuses on its own (a request without the tick)
    pg.goto(base + '/clients'); pg.locator('summary', has_text='+ New client').click()
    form = pg.locator('details.newclient form'); form.locator('[name=name]').fill('Lumaxx')
    form.evaluate("f => { f.querySelector('[name=different]')?.remove(); }")
    form.locator('button:has-text("Add client")').click(); pg.wait_for_selector('.notice')
    out = pg.locator('.notice').inner_text()
    check('A11 the server refuses a look-alike sent without the tick', 'looks like' in out and 'already a client' in out, out[:200])
    # Rename
    pg.goto(base + '/?project=BRPL'); pg.locator('details.clientedit summary').first.click()
    form = pg.locator('details.clientedit form').first; form.locator('[name=rename]').fill('Haldiram Ltd')
    check('A12 renaming a client to a look-alike is questioned', 'Haldiram' in (form.locator('.alike').inner_text() if form.locator('.alike').count() else ''))
    # Data check lists the pair made in A05 as confirmed-different: not listed
    pg.goto(base + '/clients')
    check('A13 a pair confirmed as different is not listed in the data check', 'lumex tech' not in (pg.locator('.datacheck').inner_text() if pg.locator('.datacheck').count() else ''))
    b.close()
print(f'{total} of {total} passed' if not fails else f'{fails} of {total} FAILED'); sys.exit(1 if fails else 0)
