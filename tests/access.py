# Checks the left-menu Team list, the client required on new tasks (with a new client named in the form),
# the Edit client layout, and client page access (admin lets people in or takes them off).
import json, secrets, urllib.request
from playwright.sync_api import sync_playwright
seed = json.load(open('/tmp/seed.json')); B = 'http://localhost:3111'; S = '/home/claude/tests/shots'
fails = 0
def ok(n, c, x=''):
    global fails
    print(('PASS' if c else 'FAIL'), n, '' if c else x)
    if not c: fails += 1
def settle(pg): pg.wait_for_load_state('networkidle')
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    a = b.new_context(viewport={'width': 1440, 'height': 1000}).new_page()
    a.goto(B + '/login'); settle(a); a.fill('input[name=email]', seed['email']); a.fill('input[name=password]', seed['password']); a.click('button:has-text("Sign in")'); a.wait_for_url(B + '/'); settle(a)

    # Team list
    ok('T01 Team opens into the people', (a.click('.navteam'), a.locator('#teamlist a:not(.manage)').count())[1] >= 3)
    ok('T02 admins see Manage the team', a.locator('#teamlist .manage').count() == 1)
    who = a.locator('#teamlist a:not(.manage)').nth(1); name = who.locator('.who').inner_text(); who.click(); a.wait_for_url('**person=**'); settle(a)
    ok('T03 picking a person shows their open tasks, named in the heading', a.locator('h2.viewname').inner_text() == f'{name}\u2019s open tasks', a.locator('h2.viewname').inner_text())
    ok('T04 the list stays open with the person marked', a.locator('#teamlist a[aria-current=page] .who').inner_text() == name)
    a.click('.navteam'); ok('T05 Team closes again', a.locator('#teamlist').count() == 0)

    # New task: client required, new client named in the form
    a.goto(B + '/'); settle(a); a.click('summary:has-text("Assign a task")')
    sel = a.locator('select[name=project]')
    ok('C01 client is required on a new task', sel.get_attribute('required') is not None and sel.input_value() == '')
    a.fill('input[name=title]', 'Check the meter readings'); a.select_option('select[name=assigneeId]', index=1)
    a.click('button:has-text("Assign task")'); a.wait_for_timeout(500)
    ok('C02 without a client the form does not go', a.locator('.notice.good').count() == 0 and a.evaluate("document.querySelector('select[name=project]').validity.valueMissing"))
    sel.select_option('__new'); ok('C03 + New client… asks for the name', a.locator('input[name=newClient]').is_visible())
    a.locator('details[open] form .formacts button:has-text("Cancel")').click(); a.wait_for_timeout(200)
    a.click('summary:has-text("Assign a task")')
    ok('C04 Cancel clears it', a.locator('input[name=newClient]').count() == 0 and a.locator('select[name=project]').input_value() == '')
    a.fill('input[name=title]', 'Check the meter readings'); a.select_option('select[name=assigneeId]', index=1)
    a.locator('select[name=project]').select_option('__new'); acme = f'Acme Foods {secrets.token_hex(2)}'; a.fill('input[name=newClient]', acme)
    a.click('button:has-text("Assign task")'); a.wait_for_selector('.notice.good'); settle(a)
    ok('C05 task saved and the new client added', f'{acme} added as a new client' in a.locator('.notice.good').inner_text(), a.locator('.notice.good').inner_text())
    ok('C06 the new client is a folder in the left menu', a.locator(f'.side .shelf a[data-client="{acme}"]').count() == 1)
    a.goto(B + '/'); settle(a); a.click('summary:has-text("Assign a task")')
    a.fill('input[name=title]', 'Another BRPL task'); a.select_option('select[name=assigneeId]', index=1)
    a.locator('select[name=project]').select_option('__new'); a.fill('input[name=newClient]', 'brpl')
    a.click('button:has-text("Assign task")'); a.wait_for_selector('.notice.good'); settle(a)
    ok('C07 naming a client that exists uses it, no copy', a.locator('.notice.good').inner_text().startswith('Task assigned.') and a.locator('.side .shelf a[data-client="brpl"]').count() == 0)
    a.goto(B + '/'); settle(a); a.click('summary:has-text("Assign a task")')
    a.locator('select[name=project]').select_option('__new'); a.fill('input[name=newClient]', 'Ghost Client'); a.fill('input[name=title]', 'x')
    a.evaluate("document.querySelector('input[name=title]').removeAttribute('minlength')"); a.select_option('select[name=assigneeId]', index=1)
    a.click('button:has-text("Assign task")'); a.wait_for_selector('.notice.bad'); settle(a)
    ok('C08 a refused task adds no client', a.locator('.side .shelf a[data-client="Ghost Client"]').count() == 0)

    # Edit client layout
    a.goto(B + '/?project=Celebrations'); settle(a); a.locator('summary:has-text("Edit client")').first.click(); a.wait_for_timeout(200)
    w = a.evaluate("Math.min(...[...document.querySelectorAll('details.clientedit[open] label.tick')].map(l=>l.offsetWidth))")
    ok('E01 Edit client tick boxes sit on one line with their text', w > 200, w)

    # Client page access: add a member
    a.goto(B + '/team'); settle(a); a.click('summary:has-text("Add a person")')
    tag = secrets.token_hex(3); em = f'm{tag}@example.test'; member = f'Test Member {tag}'
    a.fill('form.grid input[name=name]', member); a.fill('form.grid input[name=email]', em)
    a.click('button:has-text("Add person")'); settle(a)
    link = a.locator('li.task', has_text=em).locator('.invite input').input_value(); link = B + link[link.index('/invite/'):]
    m = b.new_context(viewport={'width': 1440, 'height': 1000}).new_page()
    pw = 'T' + secrets.token_urlsafe(12)
    m.goto(link); settle(m); m.fill('input[name=password]', pw); m.fill('input[name=confirm]', pw); m.click('button:has-text("Save password")'); m.wait_for_url(B + '/'); settle(m)
    ok('A01 a member sees Haldiram under Client pages, locked', m.locator('.sidepages .hxlink.locked').count() == 1)
    ok('A02 only admins get the access link', m.locator('.sidepages .sidelink').count() == 0 and a.locator('.sidepages .sidelink').count() == 1)
    m.click('.navteam'); ok('A03 members see the Team list without Manage the team', m.locator('#teamlist a').count() >= 3 and m.locator('#teamlist .manage').count() == 0)
    m.click('.sidepages .hxlink'); m.wait_for_url('**/haldiram'); settle(m)
    ok('A04 clicking it says they are not let in yet', m.locator('.noaccess h1').count() == 1 and m.locator('.hxrail').count() == 0)
    m.screenshot(path=S + '/a-noaccess.png')
    st = m.evaluate("fetch('/api/haldiram/query',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}).then(r=>r.status)")
    ok('A05 its data stays closed to them', st == 401, st)
    m.goto(B + '/haldiram/login'); settle(m); ok('A06 the Haldiram sign-in page sends them to the same notice', m.locator('.noaccess').count() == 1)
    a.goto(B + '/haldiram?tab=people'); settle(a)
    ok('A07 the Haldiram page lists only jouleWise people who may open it', a.locator('.hxpeople li', has_text=em).count() == 0)
    a.goto(B + '/access'); settle(a); a.screenshot(path=S + '/a-page.png', full_page=True)
    row = a.locator('.accessrow').filter(has=a.locator('h3', has_text=member))
    ok('A08 the access page shows them without access', 'No access' in row.inner_text())
    row.locator('button:has-text("Let in")').click(); a.wait_for_selector('.notice.good'); settle(a)
    ok('A09 Let in', 'can now open the Haldiram page' in a.locator('.notice.good').inner_text())
    m.goto(B + '/haldiram'); settle(m); ok('A10 now they can open it', m.locator('.hxrail').count() == 1)
    m.goto(B + '/'); settle(m); ok('A11 and the lock is gone', m.locator('.sidepages .hxlink.locked').count() == 0)
    a.goto(B + '/haldiram?tab=people'); settle(a); ok('A12 they are on the page\u2019s people now', a.locator('.hxpeople li', has_text=em).count() == 1)
    a.goto(B + '/access'); settle(a); row = a.locator('.accessrow').filter(has=a.locator('h3', has_text=member))
    row.locator('summary:has-text("Take off")').click(); row.locator('button:has-text("Cancel")').click(); a.wait_for_timeout(200)
    m.goto(B + '/haldiram'); settle(m); ok('A13 Cancel keeps them in', m.locator('.hxrail').count() == 1)
    row.locator('summary:has-text("Take off")').click(); row.locator('form button:has-text("Take off")').click(); a.wait_for_selector('.notice.good'); settle(a)
    m.goto(B + '/haldiram'); settle(m); ok('A14 taken off, the page is closed to them again', m.locator('.noaccess').count() == 1)
    row = a.locator('.accessrow', has_text='Asha Verma'); ok('A15 admins always can, with no button to change it', 'always' in row.inner_text() and row.locator('button').count() == 0)
    ph = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2).new_page(); ph.context.add_cookies(a.context.cookies())
    ph.goto(B + '/'); settle(ph); ph.click('.navteam'); ph.wait_for_timeout(200); ph.screenshot(path=S + '/a-phone.png')
    sw = ph.evaluate('document.documentElement.scrollWidth'); ok('A16 phone width fits', sw <= 390, sw)
    b.close()
print(f'{fails} failed')
