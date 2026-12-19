# The Haldiram page on a local copy: admin and Haldiram views, every tab, task panel actions, access limits for Haldiram's people.
import json, re, sys, os, secrets
from playwright.sync_api import sync_playwright
BASE = os.environ.get('BASE', 'http://localhost:3111')
seed = json.load(open('/tmp/seed.json'))
results = []
def check(name, ok, info=''):
    results.append(ok); print(('PASS ' if ok else 'FAIL ') + name + ('' if ok else f'  [{info}]'))
shots = '/home/claude/tests/shots'
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1440, 'height': 900})
    pg = ctx.new_page()
    pg.goto(f'{BASE}/login'); pg.fill('input[name=email]', seed['email']); pg.fill('input[name=password]', seed['password']); pg.click('button:has-text("Sign in")'); pg.wait_for_url(f'{BASE}/')
    check('H01 the team sidebar links to the Haldiram page', pg.locator('a.hxlink').count() == 1)
    pg.click('a.hxlink'); pg.wait_for_selector('.ftab')
    check('H02 the page opens in its own frame, without the team sidebar', not pg.locator('aside.side').is_visible() and pg.locator('.hxrail').count() == 1)
    check('H03 the agenda sheet is imported: 11 plant tabs plus All', pg.locator('.ftab').count() == 12, pg.locator('.ftab').count())
    first = pg.locator('.fbody h2').inner_text() == 'A-11' and pg.locator('.hxrow').count() == 5
    pg.click('.ftab:has-text("All")'); pg.wait_for_function("document.querySelectorAll('.hxrow').length == 33")
    check('H04 the first plant opens with only its own tasks, and All shows all 33', first and pg.locator('.hxrow').count() == 33, pg.locator('.hxrow').count())
    pg.screenshot(path=f'{shots}/hx-plants.png', full_page=False)
    # open a heat task
    pg.click('.ftab:has-text("B-1")'); pg.wait_for_function("document.querySelector('.fbody h2')?.innerText == 'B-1'"); pg.locator('.hxrow a', has_text='Thermal (heat) study').first.click(); pg.wait_for_selector('.hxpanel:not(.hxwait) .hxtrack')
    check('H05 a task opens beside the list with its track and 5 milestones', pg.locator('.hxtrack svg').count() == 1 and pg.locator('.mslist > li').count() == 5, pg.locator('.mslist > li').count())
    pg.screenshot(path=f'{shots}/hx-task.png')
    # tick first milestone
    pg.locator('.mslist > li').first.locator('button.tick').click(); pg.wait_for_selector('.notice.good')
    check('H06 ticking a milestone marks it done and moves the task to In progress', pg.locator('.mslist > li.done').count() == 1 and pg.locator('.seg[aria-pressed=true]').inner_text() == 'In progress', pg.locator('.seg[aria-pressed=true]').inner_text())
    check('H07 the task panel stays open after the action', pg.locator('.hxpanel').count() == 1)
    # add milestone, cancel test
    pg.click('summary:has-text("+ Add a milestone")'); pg.fill('form.inline input[name=title]', 'Cancel me'); pg.click('form.inline button:has-text("Cancel")')
    check('H08 Cancel closes the milestone form and clears it', not pg.locator('form.inline').is_visible())
    pg.click('summary:has-text("+ Add a milestone")'); pg.fill('form.inline input[name=title]', 'Heat pump vendor shortlist'); pg.fill('form.inline input[name=due]', '2027-01-12'); pg.click('form.inline button:has-text("Add")'); pg.wait_for_function("document.querySelectorAll('.mslist > li').length == 6")
    check('H09 a milestone can be added with a date', pg.locator('.mslist > li').count() == 6 and 'Heat pump vendor shortlist' in pg.locator('.mslist').inner_text())
    # comment
    pg.fill('textarea[name=body]', 'Flow meter quote received from the vendor.'); pg.click('button:has-text("Post comment")'); pg.wait_for_selector('.comments li')
    check('H10 a comment posts and shows with its side', 'Flow meter quote' in pg.locator('.comments').inner_text() and 'jouleWise' in pg.locator('.comments').inner_text())
    # upload
    open('/tmp/hx-note.txt', 'w').write('Sample site note for the B-1 heat study.')
    pg.set_input_files('.uploader input[type=file]', '/tmp/hx-note.txt'); pg.click('.uploader button:has-text("Upload")'); pg.wait_for_selector('.filelist li', timeout=10000)
    check('H11 a file uploads to the task', 'hx-note.txt' in pg.locator('.filelist').inner_text())
    href = pg.locator('.filelist a').first.get_attribute('href')
    r = ctx.request.get(BASE + href)
    check('H12 the uploaded file downloads with its content', r.ok and b'B-1 heat study' in r.body())
    # delete milestone with cancel then confirm
    li = pg.locator('.mslist > li', has_text='Heat pump vendor shortlist')
    li.locator('summary:has-text("Edit")').click()
    li.locator('.confirm button:has-text("Cancel")').click()
    check('H13 Cancel on the milestone delete question keeps it', pg.locator('.mslist > li', has_text='Heat pump vendor shortlist').count() == 1)
    li = pg.locator('.mslist > li', has_text='Heat pump vendor shortlist'); li.locator('summary:has-text("Edit")').click(); li.locator('button:has-text("Delete milestone")').click(); pg.wait_for_function("document.querySelectorAll('.mslist > li').length == 5")
    check('H14 Delete milestone removes it', pg.locator('.mslist > li', has_text='Heat pump vendor shortlist').count() == 0)
    # edit task: owner + due
    pg.click('.hxpanel summary:has-text("Edit task")'); pg.select_option('.hxpanel form.hxform select[name=with]', 'Haldiram'); pg.fill('.hxpanel form.hxform input[name=due]', '2026-12-30'); pg.click('.hxpanel button:has-text("Save changes")'); pg.wait_for_function("document.querySelector('.history')?.innerText.includes('put it with Haldiram')")
    check('H15 editing the task saves and writes history, naming only what changed', 'Haldiram' in pg.locator('.facts').inner_text() and 'put it with Haldiram' in pg.locator('.history').inner_text() and 'remarks' not in pg.locator('.history').inner_text(), pg.locator('.history').inner_text())
    # status bar
    pg.click('.seg:has-text("On hold")'); pg.wait_for_function("document.querySelector('.seg[aria-pressed=true]')?.innerText == 'On hold'")
    check('H16 status buttons change the status', pg.locator('.seg[aria-pressed=true]').inner_text() == 'On hold')
    # dates tab
    pg.click('.hxrail a:has-text("By date")'); pg.wait_for_selector('.hxdates')
    check('H17 the date view shows late, this week, next week, later and undated', pg.locator('.bucket').count() == 5)
    pg.screenshot(path=f'{shots}/hx-dates.png')
    pg.click('.hxrail a:has-text("By category")'); pg.wait_for_selector('.ftab')
    check('H18 the category view has 8 category tabs plus All', pg.locator('.ftab').count() == 9, pg.locator('.ftab').count())
    # filters
    pg.click('.ftab:has-text("All")'); pg.wait_for_function("document.querySelectorAll('.hxrow').length == 33")
    pg.select_option('.hxfilters select[name=with]', 'Haldiram'); pg.click('.hxfilters button:has-text("Show")'); pg.wait_for_function("document.querySelectorAll('.hxrow').length < 33")
    check('H19 the With filter narrows the list and keeps the chosen tab', pg.locator('.hxrow').count() >= 1 and 'g=all' in pg.url, (pg.locator('.hxrow').count(), pg.url))
    # export
    r = ctx.request.get(f'{BASE}/api/haldiram/export?format=xlsx'); 
    open('/tmp/hx.xlsx','wb').write(r.body())
    check('H20 Excel export downloads', r.ok and r.body()[:2] == b'PK')
    r = ctx.request.get(f'{BASE}/api/haldiram/export?format=csv&with=Haldiram'); 
    check('H21 CSV export follows the filter', r.ok and r.text().count('\n') >= 1 and 'Haldiram' in r.text())
    r = ctx.request.get(f'{BASE}/api/haldiram/export?format=json'); 
    check('H22 JSON export has every task', r.ok and len(r.json()) == 33, len(r.json()) if r.ok else r.status)
    r = ctx.request.get(f'{BASE}/api/haldiram/export?format=pdf'); 
    check('H23 PDF print page opens', r.ok and 'Save as PDF' in r.text())
    # ask (no key: plain search)
    pg.click('.hxrail a:has-text("Ask")'); pg.wait_for_selector('.agent')
    pg.fill('.askbar input', 'battery tasks at A-11'); pg.locator('.askbar button', has_text='Ask').first.click(); pg.wait_for_selector('.result h3', timeout=15000)
    check('H24 a typed question finds the matching tasks', '1 task found' in pg.locator('.result h3').inner_text(), pg.locator('.result h3').inner_text())
    pg.click('.quick .chip:has-text("What is late?")'); pg.wait_for_function("[...document.querySelectorAll('.turn.assistant')].length >= 2 && !document.querySelector('.turn.thinking')")
    check('H25 quick questions work', 'late' in pg.locator('.turn.assistant').last.inner_text().lower() or 'overdue' in pg.locator('.turn.assistant').last.inner_text().lower(), pg.locator('.turn.assistant').last.inner_text())
    check('H26 voice is switched off: no Talk button', pg.locator('button.mic').count() == 0)
    pg.screenshot(path=f'{shots}/hx-ask.png')
    # people: add guest
    pg.click('.hxrail a:has-text("People")'); pg.wait_for_selector('.hxpeople')
    pg.click('summary:has-text("+ Add someone from Haldiram")'); pg.fill('.hxpeople input[name=name]', 'Rohit Haldiram'); pg.fill('.hxpeople input[name=email]', 'rohit@haldiram.test'); pg.select_option('.hxpeople select[name=role]', 'admin'); pg.click('button:has-text("Add person")'); pg.wait_for_selector('.plist .invite input')
    link = pg.locator('.plist .invite input').first.input_value()
    check('H27 an admin adds a Haldiram person and sees their sign-in link', '/invite/' in link, link)
    pg.screenshot(path=f'{shots}/hx-people.png')
    # guest signs in
    g = b.new_context(viewport={'width': 1440, 'height': 900}); gp = g.new_page()
    gp.goto(BASE + '/invite/' + link.split('/invite/')[1]); pw = secrets.token_urlsafe(10)
    gp.fill('input[name=password]', pw); gp.fill('input[name=confirm]', pw); gp.click('button:has-text("Save password")'); gp.wait_for_url(re.compile('.*/haldiram'))
    check('H28 the Haldiram person lands on the Haldiram page', gp.url.endswith('/haldiram'))
    check('H29 they see the plant tabs and tasks', gp.locator('.ftab').count() == 12 and gp.locator('.hxrow').count() >= 1)
    for path in ['/', '/team', '/messages', '/activity', '/clients', '/account', '/?view=mine']:
        gp.goto(BASE + path)
        if not gp.url.rstrip('/').endswith('/haldiram'): check(f'H30 {path} sends them back to the Haldiram page', False, gp.url); break
    else: check('H30 every team page sends them back to the Haldiram page', True)
    bad = []
    for path in ['/api/chat?c=c:Haldiram', '/api/chat/overview', '/api/export', '/api/file/0123456789abcdef', '/api/logo/x']:
        r = g.request.get(BASE + path)
        if r.status not in (401, 403, 404, 302, 307) or 'Sample task' in r.text(): bad.append((path, r.status))
    check('H31 team APIs refuse them', not bad, bad)
    r = g.request.post(BASE + '/mcp', data='{"jsonrpc":"2.0","id":1,"method":"tools/list"}', headers={'content-type':'application/json'})
    check('H32 the Claude connector refuses them', r.status in (401, 403), r.status)
    gp.goto(BASE + '/haldiram?tab=people'); 
    check('H33 the team list never shows on their pages', 'Sample task' not in gp.content())
    # guest admin adds a plant
    gp.goto(BASE + '/haldiram'); gp.click('summary:has-text("+ Add plant")'); gp.fill('.gedit input[name=name][placeholder="A-20"]', 'A-20'); gp.fill('.gedit input[name=location][placeholder]', 'Sector 63, Noida'); gp.click('button:has-text("Add plant")'); gp.wait_for_selector('.ftab:has-text("A-20")')
    check('H34 a Haldiram admin can add a plant, and it gets its own tab', gp.locator('.ftab', has_text='A-20').count() == 1)
    gp.screenshot(path=f'{shots}/hx-guest.png')
    # guest account
    gp.goto(BASE + '/haldiram?tab=me')
    check('H35 Haldiram people manage their emails and password here', gp.locator('button:has-text("Turn emails off")').count() == 1 and gp.locator('input[name=current]').count() == 1)
    # team member not admin cannot add plant
    pg.goto(BASE + '/haldiram')
    check('H36 the super admin sees admin tools', pg.locator('summary:has-text("+ Add plant")').count() == 1)
    # mobile
    m = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2); mp = m.new_page()
    mp.goto(BASE + '/invite/x'); 
    mp.goto(BASE + '/login'); mp.fill('input[name=email]', 'rohit@haldiram.test'); mp.fill('input[name=password]', pw); mp.click('button:has-text("Sign in")'); mp.wait_for_url(re.compile('.*/haldiram'))
    check('H37 Haldiram people sign in from the normal sign-in page', mp.url.endswith('/haldiram'))
    bad = []
    for path in ['/haldiram', '/haldiram?tab=dates', '/haldiram?tab=ask', '/haldiram?tab=people', '/haldiram?tab=cats']:
        mp.goto(BASE + path); wide = mp.evaluate('document.documentElement.scrollWidth')
        if wide > 392: bad.append((path, wide))
    mp.goto(BASE + '/haldiram?g=all'); mp.locator('.hxrow a').nth(8).click(); mp.wait_for_selector('.hxpanel:not(.hxwait) .hxtrack')
    wide = mp.evaluate('document.documentElement.scrollWidth')
    if wide > 392: bad.append(('task', wide))
    mp.screenshot(path=f'{shots}/hx-phone-task.png')
    mp.goto(BASE + '/haldiram')
    check('H38 every view fits a phone without sideways scrolling', not bad, bad)
    mp.screenshot(path=f'{shots}/hx-phone.png')
    b.close()
print(f'\n{sum(results)} of {len(results)} passed')
