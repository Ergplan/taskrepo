# After the move the app runs on the new database with everything the old one had (localhost, test values).
import json, os, subprocess, sys
from playwright.sync_api import sync_playwright
B = os.environ['BASE']; seed = json.load(open('/tmp/seed.json')); fails = 0; total = 0
def check(name, ok, info=''):
    global fails, total
    total += 1; fails += 0 if ok else 1
    print(('PASS  ' if ok else 'FAIL  ') + name + ('' if ok else f'  {info}'), flush=True)
def count(db, sql):
    return int(subprocess.check_output(['psql', '-h', '/tmp/pg', '-p', '5433', '-U', 'postgres', db, '-tAc', sql]).decode().strip())
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1366, 'height': 900})
    pg.goto(f'{B}/login'); pg.fill('input[name=email]', seed['email']); pg.fill('input[name=password]', seed['password']); pg.click('button:has-text("Sign in")'); pg.wait_for_url(f'{B}/')
    pg.goto(f'{B}/haldiram'); pg.wait_for_load_state('networkidle')
    old_tasks = count('hx1', 'select count(*) from hx_tasks')
    shown = pg.locator('[data-task], .hx-row, tr[data-id]').count()
    body = pg.inner_text('body')
    check('V01 the Haldiram page opens on the new database', 'Haldiram' in body and 'went wrong' not in body.lower(), body[:200])
    titles = subprocess.check_output(['psql', '-h', '/tmp/pg', '-p', '5433', '-U', 'postgres', 'hx1', '-tAc', 'select title from hx_tasks order by at limit 3']).decode().split('\n')
    check('V02 tasks from the old database show on the page', all(t.strip()[:20] in body for t in titles if t.strip()), titles)
    before = count('hx2', 'select count(*) from chat_msgs')
    pg.goto(f'{B}/?project=Haldiram'); pg.wait_for_selector('.folderchat textarea')
    pg.fill('.folderchat textarea', 'Message after the move'); pg.keyboard.press('Enter'); pg.wait_for_timeout(2500)
    check('V03 a new chat message is saved in the new database, not the old one', count('hx2', 'select count(*) from chat_msgs') == before + 1 and count('hx1', "select count(*) from chat_msgs where body = 'Message after the move'") == 0)
    pg.goto(f'{B}/proposals'); pg.wait_for_selector('.pr-list, .pr-empty')
    check('V04 proposals saved in the old database are brought over from the new one', 'Old Haldiram offer' in pg.inner_text('body'))
    b.close()
print(f'{total} of {total} passed' if not fails else f'{fails} of {total} FAILED'); sys.exit(1 if fails else 0)
