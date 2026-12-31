# Team boards: the "ergOS Next Level" project. Anyone on it starts a master task, gives sub-tasks to other people on it,
# and talks it through in the thread underneath; Claude answers in the thread only when asked (a stand-in plays Claude).
# Start the app with ANTHROPIC_API_KEY=test-key-local ANTHROPIC_API_URL=http://127.0.0.1:3333 RESEND_API_KEY=local-test-x MAIL_API_URL=http://127.0.0.1:3222/emails APP_URL=<BASE>.
import json, os, re, secrets, threading, time
from http.server import BaseHTTPRequestHandler, HTTPServer
from playwright.sync_api import sync_playwright
BASE = os.environ['BASE']; who = json.load(open('/tmp/seed.json')); FILE = os.environ['DATA_DIR'] + '/sites.json'
fails = 0; total = 0
# A stand-in for the mail service on this machine: it keeps who each email was for and its subject.
MAILS = []
class Inbox(BaseHTTPRequestHandler):
    def do_POST(self):
        j = json.loads(self.rfile.read(int(self.headers.get('content-length', 0))) or b'{}')
        MAILS.append((str((j.get('to') or ['?'])[0]).split('@')[0], j.get('subject', '')))
        self.send_response(200); self.send_header('content-type', 'application/json'); self.end_headers(); self.wfile.write(b'{"id":"x"}')
    def log_message(self, *a): pass
threading.Thread(target=HTTPServer(('127.0.0.1', 3222), Inbox).serve_forever, daemon=True).start()
def mailed(to, subject, wait=8):
    end = time.time() + wait
    while time.time() < end:
        if (to, subject) in MAILS: return True
        time.sleep(0.2)
    return False
def check(name, ok, detail=''):
    global fails, total
    total += 1; fails += 0 if ok else 1
    print(('PASS  ' if ok else 'FAIL  ') + name + ('' if ok else f'  {str(detail)[:500]}'), flush=True)
def board(): return next(s for s in json.load(open(FILE))['sites'] if s['slug'] == 'ergos-next-level')
P = BASE + '/projects/ergos-next-level'
def settle(pg): pg.wait_for_load_state('networkidle')
def said(pg, text):
    try: pg.locator('.notice', has_text=text).first.wait_for(timeout=20000); return True
    except Exception: return False
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    def login(email, pw, size=(1440, 1000)):
        pg = b.new_context(viewport={'width': size[0], 'height': size[1]}).new_page()
        pg.goto(BASE + '/login'); pg.fill('[name=email]', email); pg.fill('[name=password]', pw); pg.click('button:has-text("Sign in")'); pg.wait_for_url(re.compile(r'/(projects.*)?$')); return pg
    a = login(who['email'], who['password']); errs = []
    def join(name, email):
        a.goto(BASE + '/team'); settle(a); a.click('summary:has-text("Add a person")'); a.fill('form.grid input[name=name]', name); a.fill('form.grid input[name=email]', email); a.click('button:has-text("Add person")'); settle(a)
        link = a.locator('li.task', has_text=email).locator('.invite input').input_value(); link = BASE + link[link.index('/invite/'):]; pw = 'T' + secrets.token_urlsafe(12)
        m = b.new_context(viewport={'width': 1440, 'height': 1000}).new_page(); m.on('pageerror', lambda e: errs.append(str(e)[:200]))
        m.goto(link); m.fill('input[name=password]', pw); m.fill('input[name=confirm]', pw); m.click('button:has-text("Save password")'); m.wait_for_url(re.compile(r'/$')); settle(m); return m, pw
    a.on('pageerror', lambda e: errs.append(str(e)[:200]))
    a.goto(BASE + '/projects'); settle(a)
    card = a.locator('.ps-card', has_text='ergOS Next Level')
    check('B01 the project is there for admins, shown as a team board', card.count() == 1 and 'Team board: 0 open master tasks' in card.inner_text() and board().get('kind') == 'open')
    a.goto(P); settle(a)
    tabs = [t.split('\n')[0].strip() for t in a.locator('.ps-tabs a').all_inner_texts()]
    check('B02 it has Work and People in place of a plan, and explains how it works', tabs == ['Work', 'People'] and a.locator('.ps-streams').count() == 0 and 'How this project works' in a.inner_text('.bd-pane') and 'Nobody is on this project yet' in a.inner_text('.bd-pane') and 'Ask Claude' in a.inner_text('.bd-pane'), tabs)
    ravi, rpw = join('Ravi Row', 'ravib@example.test'); tara, _ = join('Tara Two', 'tarab@example.test'); omar, _ = join('Omar Out', 'omarb@example.test')
    r = ravi.goto(P)
    check('B03 someone who is not on the project cannot open it', r.status == 404)
    for n in ['Ravi Row', 'Tara Two']:
        a.goto(P + '?tab=people'); a.locator('summary', has_text='Add team member').click(); a.locator('form', has_text='Add to project').locator('select').select_option(label=n); a.click('button:has-text("Add to project")'); said(a, 'Added')
    ravi.goto(BASE + '/projects'); settle(ravi)
    check('B04 once added, the person sees the project', ravi.locator('.ps-card', has_text='ergOS Next Level').count() == 1 and ravi.locator('.ps-card').count() == 1 and omar.goto(P).status == 404)

    # ---- a master task and its sub-tasks
    ravi.goto(P); settle(ravi)
    f = ravi.locator('.bd-new form'); f.locator('[name=title]').fill('Faster load of the 15-minute dashboard'); f.locator('[name=details]').fill('Plant users wait 12 seconds for a day of blocks.\nGood is under 3 seconds.'); f.locator('button.btn.accent').click()
    ok = said(ravi, 'Master task started'); mid = re.search(r'task=([0-9a-f]{12})', ravi.url)
    check('B05 any member starts a master task and lands on it', ok and mid and 'Faster load of the 15-minute dashboard' in ravi.inner_text('.bd-head') and 'Started by Ravi Row'.lower() in ravi.inner_text('.bd-head').lower() and ravi.locator('.bd-item[aria-current]').count() == 1 and 'under 3 seconds' in ravi.inner_text('.bd-details'), ravi.url)
    mid = mid.group(1)
    def add_sub(pg, title, person, due=''):
        f = pg.locator('.bd-block > form.bd-add'); f.locator('[name=title]').fill(title); f.locator('select').select_option(label=person)
        if due: f.locator('[name=due]').fill(due)
        f.locator('button').click()
        try: pg.locator('.bd-sub', has_text=title).first.wait_for(timeout=20000); return said(pg, 'Sub-task added')
        except Exception: return False
    opts = ravi.locator('.bd-block > form.bd-add select option').all_inner_texts()
    ok = add_sub(ravi, 'Profile the block query', 'Tara Two', '2027-01-08') and add_sub(ravi, 'Cache the day summary', 'Ravi Row (you)')
    rows = ravi.locator('.bd-sub')
    check('B06 sub-tasks go to people on the project, and only to them', ok and rows.count() == 2 and 'Tara Two' in rows.nth(0).inner_text() and '8 Jan 2027' in rows.nth(0).inner_text() and opts == ['Who is it for?', 'Ravi Row (you)', 'Tara Two'], opts)
    check('B06b the person given a sub-task is told by email; nobody is emailed about a sub-task they gave themselves', mailed('tarab', 'Ravi Row gave you a sub-task on ergOS Next Level: Profile the block query') and not any('Cache the day summary' in m[1] for m in MAILS), MAILS[-4:])
    tara.goto(BASE + '/'); settle(tara)
    check('B07 the person given a sub-task sees the project in the left menu with their count', tara.locator('.sitelink', has_text='ergOS Next Level').locator('.sitecount').inner_text().strip() == '1')
    tara.goto(P); settle(tara)
    check('B08 they find it under Mine and from the link for their open sub-tasks', 'Your open sub-tasks' in tara.inner_text('.ps-tabs') and (tara.locator('.bd-filter a', has_text='Mine').click(), settle(tara), tara.locator('.bd-item').count() == 1)[2])
    tara.locator('.bd-item').first.click(); settle(tara)
    ok = add_sub(tara, 'Share last week\'s slow query log', 'Ravi Row')
    check('B09 another member adds a sub-task under someone else\'s master task, for the person who started it', ok and tara.locator('.bd-sub').count() == 3)
    mine = tara.locator('.bd-sub', has_text='Profile the block query'); other = tara.locator('.bd-sub', has_text='Cache the day summary')
    check('B10 a person can change and close their own sub-task, not someone else\'s', mine.locator('summary:has-text("Done")').count() == 1 and mine.locator('summary.iconbtn[title="Change"]').count() == 1 and other.locator('summary').count() == 0 and tara.locator('.bd-foot summary:has-text("Close master task")').count() == 0)
    mine.locator('summary:has-text("Done")').click(); mine.locator('textarea[name=update]').fill('The block query does a full scan. Trace is in the thread.'); mine.locator('button:has-text("Close sub-task")').click()
    ok = said(tara, 'Sub-task closed. 2 still open'); row = tara.locator('.bd-sub.done')
    check('B11 closing a sub-task needs an update, and the master task shows the progress', ok and row.count() == 1 and 'Tara Two: The block query does a full scan.' in row.inner_text() and '1 of 3 sub-tasks done' in tara.inner_text('.bd-facts'))

    check('B11b the person who gave the sub-task is told it is closed', mailed('ravib', 'Tara Two closed a sub-task on ergOS Next Level: Profile the block query') and ('tarab', 'Tara Two closed a sub-task on ergOS Next Level: Profile the block query') not in MAILS, MAILS[-4:])

    # ---- the thread
    tara.locator('.bd-say textarea').fill('Full scan on blocks_15m. An index on (meter_id, block_start) should fix most of it.'); tara.locator('.bd-say button').click(); ok = said(tara, 'Posted')
    ravi.goto(f'{P}?task={mid}'); settle(ravi)
    check('B12 what is written in the thread is seen by the others on the master task', ok and ravi.locator('.bd-msg').count() == 1 and 'Tara Two' in ravi.inner_text('.bd-msg') and 'index on (meter_id, block_start)' in ravi.inner_text('.bd-msg'))

    check('B12b a message in the thread is emailed to the others with a hand in the master task, not to its writer', mailed('ravib', 'Tara Two wrote on ergOS Next Level: Faster load of the 15-minute dashboard') and not any(m[0] == 'tarab' and 'wrote on' in m[1] for m in MAILS), MAILS[-4:])

    # ---- Claude, when asked
    before = len(board()['tasks']); sent = len(MAILS)
    ravi.locator('.bd-ask summary').click(); ravi.locator('.bd-ask button.btn.accent').click(); ok = said(ravi, 'Claude answered with 3 ideas')
    ai = ravi.locator('.bd-msg.ai')
    check('B13 asked for suggestions, Claude answers in the thread with ideas, marked as AI and with who asked', ok and ai.count() == 1 and 'AI, asked by Ravi Row' in ai.inner_text() and ai.locator('.bd-ideas > li').count() == 3 and 'There are 3 sub-tasks so far' in ai.inner_text(), ai.inner_text() if ai.count() else '')
    time.sleep(1.5)
    check('B14 Claude changed nothing itself and emailed nobody', len(board()['tasks']) == before and ravi.locator('.bd-sub').count() == 3 and len(MAILS) == sent, MAILS[sent:])
    tara.goto(f'{P}?task={mid}'); settle(tara)
    idea = tara.locator('.bd-ideas > li', has_text='Add an index for the 15-minute block lookups')
    idea.locator('summary').click(); idea.locator('select').select_option(label='Ravi Row'); idea.locator('button:has-text("Add sub-task")').click(); ok = said(tara, 'Sub-task added for Ravi Row')
    idea = tara.locator('.bd-ideas > li', has_text='Add an index for the 15-minute block lookups')
    check('B15 anyone on the project takes up an idea as a sub-task for a person, once', ok and tara.locator('.bd-sub', has_text='Add an index for the 15-minute block lookups').count() == 1 and 'Added as a sub-task' in idea.inner_text() and idea.locator('summary').count() == 0 and tara.locator('.bd-sub').count() == 4)
    ravi.goto(f'{P}?task={mid}'); settle(ravi)
    ravi.locator('.bd-ask summary').click(); ravi.locator('.bd-ask [name=question]').fill('Please answer in prose: where do we start?'); ravi.locator('.bd-ask button.btn.accent').click(); ok = said(ravi, 'Claude answered in the thread')
    check('B16 a question can be asked in words; an answer without ideas is shown as plain advice', ok and ravi.locator('.bd-msg.ai').count() == 2 and 'measuring where the time goes' in ravi.locator('.bd-msg.ai').last.inner_text() and ravi.locator('.bd-msg.ai').last.locator('.bd-ideas').count() == 0)

    # ---- closing the master task
    ravi.locator('.bd-foot summary:has-text("Close master task")').click()
    check('B17 a master task cannot be closed while sub-tasks are open', '3 sub-tasks are still open' in ravi.inner_text('.bd-foot') and ravi.locator('.bd-foot textarea').count() == 0)
    for _ in range(3):
        row = ravi.locator('.bd-sub:not(.done)').first; row.locator('summary:has-text("Done")').click(); row.locator('textarea[name=update]').fill('Done and checked on the Sandila data.'); row.locator('button:has-text("Close sub-task")').click(); said(ravi, 'Sub-task closed'); ravi.goto(f'{P}?task={mid}'); settle(ravi)
    ravi.locator('.bd-foot summary:has-text("Close master task")').click(); ravi.locator('.bd-foot textarea').fill('Dashboard loads a day of blocks in 2.1 seconds.'); ravi.locator('.bd-foot button:has-text("Close master task")').click(); ok = said(ravi, 'Master task closed')
    ravi.goto(P + '?show=closed'); settle(ravi)
    check('B18 with every sub-task done, the person who started it closes it with what was achieved', ok and ravi.locator('.bd-item').count() == 1 and ravi.locator('.bd-filter a', has_text='Open').inner_text().split()[-1] == '0')
    ravi.locator('.bd-item').first.click(); settle(ravi)
    check('B19 a closed master task keeps its record and takes no new sub-tasks', '2.1 seconds' in ravi.inner_text('.bd-update') and ravi.locator('.bd-block > form.bd-add').count() == 0 and ravi.locator('.bd-ask').count() == 0 and ravi.locator('.bd-foot button:has-text("Reopen master task")').count() == 1)

    # ---- a project with a plan is as before
    a.goto(BASE + '/projects/satya-renewables'); settle(a)
    check('B20 projects that keep a plan are unchanged', a.locator('.ps-tabs a').count() == 7 and a.locator('.bd').count() == 0 and a.locator('.ps-streams a').count() == 5)

    # ---- screens
    ravi.goto(P); settle(ravi); f = ravi.locator('.bd-new'); f.locator('summary').click(); f.locator('[name=title]').fill('Alerts when a meter stops sending data'); f.locator('[name=details]').fill('Today a dead meter is noticed only when the monthly report is made.'); f.locator('form button.btn.accent').click(); said(ravi, 'Master task started')
    add_sub(ravi, 'List the meters that went silent last quarter', 'Tara Two', '2027-01-12'); add_sub(ravi, 'Decide who gets the alert at each plant', 'Ravi Row (you)', '2027-01-15')
    ravi.locator('.bd-say textarea').fill('Plant heads asked for a WhatsApp message, not email.'); ravi.locator('.bd-say button').click(); ravi.locator('.bd-msg').first.wait_for(timeout=20000)
    ravi.locator('.bd-ask summary').click(); ravi.locator('.bd-ask button.btn.accent').click(); said(ravi, 'Claude answered')
    os.makedirs('/home/claude/out', exist_ok=True); ravi.set_viewport_size({'width': 1280, 'height': 720}); ravi.wait_for_timeout(300)
    box = ravi.locator('.bd-block > form.bd-add [name=title]').bounding_box()
    check('B20b on a laptop screen the box for the sub-task is wide enough to write in', box['width'] >= 380, box)
    ravi.screenshot(path='/home/claude/out/ergOS Next Level board.png', full_page=True)
    ph = login('ravib@example.test', rpw, (390, 844)); ph.goto(ravi.url.split('&done')[0]); settle(ph)
    over = ph.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')
    small = ph.evaluate("[...document.querySelectorAll('.bd button, .bd summary, .bd-filter a, .bd-item')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 40).map(e => (e.className || e.tagName) + ':' + Math.round(e.getBoundingClientRect().height))")
    check('B21 on a phone nothing runs off the side and everything is big enough to tap', over <= 1 and not small, (over, small[:6]))
    ph.screenshot(path='/tmp/board-phone.png', full_page=True)
    check('B22 no script errors on any page opened', not errs, errs)
    b.close()
print(f'{total - fails}/{total} checks passed' if not fails else f'{fails} of {total} checks FAILED')
