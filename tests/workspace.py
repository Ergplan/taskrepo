# The project workspace after the declutter: the app's left menu hides and comes back, the sections are tabs across the top,
# activities are a listing with a pen on each line, and a work stream's notes sit behind a pen instead of a card.
import json, os, re, secrets
from playwright.sync_api import sync_playwright
BASE = os.environ['BASE']; who = json.load(open('/tmp/seed.json'))
fails = 0; total = 0
def check(name, ok, detail=''):
    global fails, total
    total += 1; fails += 0 if ok else 1
    print(('PASS  ' if ok else 'FAIL  ') + name + ('' if ok else f'  {str(detail)[:400]}'), flush=True)
P = BASE + '/projects/satya-renewables'
def settle(pg): pg.wait_for_load_state('networkidle')
def said(pg, text):
    try: pg.locator('.notice', has_text=text).first.wait_for(timeout=15000); return True
    except Exception: return False
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    def login(email, pw, size=(1440, 1000)):
        pg = b.new_context(viewport={'width': size[0], 'height': size[1]}).new_page()
        pg.goto(BASE + '/login'); pg.fill('[name=email]', email); pg.fill('[name=password]', pw); pg.click('button:has-text("Sign in")'); pg.wait_for_url(re.compile(r'/(projects.*)?$')); return pg
    a = login(who['email'], who['password']); errs = []
    a.on('pageerror', lambda e: errs.append(str(e)[:200]))
    def join(name, email, client=False):
        if client:
            a.goto(P + '?tab=people'); a.locator('summary', has_text='Add client person').click(); f = a.locator('form', has_text='Add and send link'); f.locator('[name=name]').fill(name); f.locator('[name=email]').fill(email); f.locator('button:has-text("Add and send link")').click(); settle(a)
            link = '/invite/' + next(u['invite'] for u in json.load(open(os.environ['DATA_DIR'] + '/state.json'))['staff'] if u['email'] == email)
        else:
            a.goto(BASE + '/team'); settle(a); a.click('summary:has-text("Add a person")'); a.fill('form.grid input[name=name]', name); a.fill('form.grid input[name=email]', email); a.click('button:has-text("Add person")'); settle(a)
            link = a.locator('li.task', has_text=email).locator('.invite input').input_value()
        link = BASE + link[link.index('/invite/'):]; pw = 'T' + secrets.token_urlsafe(12)
        m = b.new_context(viewport={'width': 1440, 'height': 1000}).new_page()
        m.goto(link); m.fill('input[name=password]', pw); m.fill('input[name=confirm]', pw); m.click('button:has-text("Save password")'); m.wait_for_url(re.compile(r'/(projects.*)?$')); settle(m); return m, email, pw
    a.goto(BASE + '/projects'); settle(a)
    ravi, remail, rpw = join('Ravi Row', 'ravir@example.test')
    a.goto(P + '?tab=people'); a.locator('summary', has_text='Add team member').click(); a.locator('form', has_text='Add to project').locator('select').select_option(label='Ravi Row'); a.click('button:has-text("Add to project")'); settle(a)
    cl, _, _ = join('Alok Client', 'alok@satya.example.test', client=True)

    # ---- the frame
    a.goto(P); settle(a)
    box = lambda loc: loc.bounding_box()
    check('W01 the sections are tabs across the top and the work streams a row under them, with no second side menu', a.locator('.ps-tabs a').count() == 7 and a.locator('.ps-streams a').count() == 5 and a.locator('.ps-cols').count() == 0 and box(a.locator('.ps-tabs'))['width'] > 900 and box(a.locator('.ps-tabs a').first)['y'] < box(a.locator('.ps-streams a').first)['y'])
    check('W02 the header is one short band, not a tall banner', a.locator('.ps-head').count() == 0 and box(a.locator('.ps-headbar'))['height'] < 90 and 'Lead:' in a.inner_text('.ps-headbar') and 'Admin' in a.inner_text('.ps-headbar'), box(a.locator('.ps-headbar')))
    w0 = box(a.locator('.ps-main'))['width']

    # ---- the app's left menu hides and comes back
    a.locator('.sidetoggle.menu').click(); a.wait_for_timeout(200)
    w1 = box(a.locator('.ps-main'))['width']
    check('W03 the button beside the name hides the left menu and the page takes the width', not a.locator('.side').is_visible() and w1 > w0 + 150 and a.locator('.sidetoggle.page').is_visible(), (w0, w1))
    a.goto(P + '?tab=plan'); settle(a)
    check('W04 it stays hidden on the next page, with no flash of the menu in the page as sent', not a.locator('.side').is_visible() and 'data-side="closed"' in a.content())
    a.locator('.sidetoggle.page').click(); a.wait_for_timeout(200)
    check('W05 the Menu button brings it back', a.locator('.side').is_visible() and not a.locator('.sidetoggle.page').is_visible())
    a.keyboard.press('['); a.wait_for_timeout(150); hid = not a.locator('.side').is_visible()
    a.keyboard.press('['); a.wait_for_timeout(150)
    check('W06 the [ key does the same', hid and a.locator('.side').is_visible())
    s1 = BASE + a.locator('.ps-streams a').first.get_attribute('href')
    a.goto(s1); settle(a); a.locator('summary', has_text='Add activity').click(); a.locator('details[open] [name=title]').first.fill('Bid [draft] review'); a.wait_for_timeout(150)
    check('W07 typing [ in a box does not hide the menu', a.locator('.side').is_visible())
    a.goto(s1); settle(a)

    # ---- activities as a listing
    rows = a.locator('.ps-rows > li.ps-row'); head = a.locator('.ps-rowhead').first.inner_text().split('\n')
    check('W08 the activities are a listing under column names, one line each', [h for h in head if h.strip()] == ['Activity', 'Owner', 'Dates', 'Status', 'Progress'] and rows.count() == 4 and all(box(rows.nth(i))['height'] <= 64 for i in range(4)), ([box(rows.nth(i))['height'] for i in range(4)], head))
    r0 = rows.first
    check('W09 each line ends in a pen and a bin, with no worded buttons', r0.locator('.iconbtn').count() == 2 and r0.locator('summary', has_text='Change').count() == 0 and r0.locator('summary.iconbtn').first.get_attribute('title') == 'Set dates' and not r0.locator('form').first.is_visible())
    r0.locator('summary.iconbtn').first.click()
    f = r0.locator('form').first; opened = f.is_visible() and box(f)['width'] > box(r0)['width'] - 40
    f.locator('[name=start]').fill('2027-01-04'); f.locator('[name=end]').fill('2027-02-26'); f.locator('[name=ownerId]').select_option(label='Ravi Row'); f.locator('button.btn.accent').first.click()
    ok = said(a, 'saved') or said(a, 'Saved'); t = a.locator('.ps-rows > li.ps-row').first.inner_text()
    check('W10 the pen opens the form across the line, and the saved dates and owner show in their columns', opened and ok and 'Ravi Row' in t and '4 Jan 2027 to 26 Feb 2027' in t, t)
    check('W11 the pen now reads Change', a.locator('.ps-rows > li.ps-row').first.locator('summary.iconbtn').first.get_attribute('title') == 'Change')

    # ---- the work stream's notes: a pen beside the name, no card
    check('W12 there is no notes card; the name has a pen beside it', a.locator('h3', has_text='Notes and detailing').count() == 0 and a.locator('.ps-titleline summary.iconbtn').count() == 1 and abs(box(a.locator('.ps-titleline summary.iconbtn'))['y'] - box(a.locator('.ps-titleline h2'))['y']) < 20)
    a.locator('.ps-titleline summary.iconbtn').click(); f = a.locator('.ps-titleline form'); f.locator('[name=note]').fill('EPC bids are compared on rate per Wp.\nSite visits every fortnight.'); f.locator('button.btn.accent').first.click()
    ok = said(a, 'saved') or said(a, 'Saved')
    check('W13 notes written through the pen show as text under the name', ok and 'EPC bids are compared on rate per Wp.' in a.inner_text('.ps-lede') and not a.locator('.ps-titleline form').is_visible())

    # ---- the owner of an activity, and the client's person
    ravi.goto(s1); settle(ravi); rr = ravi.locator('.ps-rows > li.ps-row')
    check('W14 the owner gets a pen that reports progress on their own line only, and no bin', rr.first.locator('summary.iconbtn').count() == 1 and rr.first.locator('summary.iconbtn').get_attribute('title') == 'Report progress' and rr.nth(1).locator('.iconbtn').count() == 0 and ravi.locator('.ps-titleline summary.iconbtn').count() == 0)
    rr.first.locator('summary.iconbtn').click(); f = rr.first.locator('form').first
    if f.locator('[name=auto]').count() and f.locator('[name=auto]').is_checked(): f.locator('[name=auto]').uncheck()
    f.locator('[name=progress]').fill('40'); f.locator('button.btn.accent').first.click(); ok = said(ravi, 'saved') or said(ravi, 'Saved')
    check('W15 their progress shows in the Progress column', ok and '40%' in ravi.locator('.ps-rows > li.ps-row').first.locator('.c-prog').inner_text(), ravi.locator('.ps-rows > li.ps-row').first.inner_text())
    cl.goto(s1); settle(cl)
    check('W16 the client\'s person sees the listing and the notes, with nothing to change and no menu button', cl.locator('.ps-rows > li.ps-row').count() == 4 and cl.locator('.iconbtn').count() == 0 and 'EPC bids are compared' in cl.inner_text('.ps-main') and cl.locator('.sidetoggle').count() == 0 and 'Signed in as Alok Client' in cl.inner_text('body'))

    # ---- the plan tab uses the same listing
    a.goto(P + '?tab=plan'); settle(a)
    check('W17 the Plan tab lists every activity the same way, grouped by work stream with a count', a.locator('.ps-rows > li.ps-row').count() == 15 and a.locator('.ps-rowhead').count() == 1 and a.locator('.ps-group h4 .ps-count').first.inner_text().strip() == '4')

    # ---- phone
    ph = login(remail, rpw, (390, 844)); ph.goto(s1); settle(ph)
    pen = ph.locator('.ps-rows > li.ps-row').first.locator('summary.iconbtn')
    over = ph.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')
    check('W18 on a phone the lines stack, the pen is big enough to tap, nothing runs off the side and the hide button is not shown', box(pen)['width'] >= 40 and box(pen)['height'] >= 40 and over <= 1 and not ph.locator('.sidetoggle').first.is_visible() and not ph.locator('.ps-rowhead').first.is_visible(), (box(pen), over))
    tabs = ph.locator('.ps-tabs a'); check('W19 tabs and work stream pills are at least 40 px tall on a phone', all(box(tabs.nth(i))['height'] >= 40 for i in range(tabs.count())) and box(ph.locator('.ps-streams a').first)['height'] >= 40)
    check('W20 no script errors on any page opened', not errs, errs)
    b.close()
print(f'{total - fails}/{total} checks passed' if not fails else f'{fails} of {total} checks FAILED')
