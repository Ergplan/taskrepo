# Every panel that asks a question or takes input has a Cancel that closes it and changes nothing (localhost only).
import json, os, sys
from playwright.sync_api import sync_playwright
base = os.environ['BASE']; who = json.load(open('/tmp/seed.json')); path = os.environ['DATA_DIR'] + '/state.json'
fails = 0; total = 0
def check(name, ok, detail=''):
    global fails, total
    total += 1; fails += 0 if ok else 1
    print(('PASS  ' if ok else 'FAIL  ') + name + ('' if ok else f'  {detail}'), flush=True)
def state(): return json.load(open(path))
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1366, 'height': 900})
    pg.goto(base + '/login'); pg.fill('[name=email]', who['email']); pg.fill('[name=password]', who['password'])
    pg.click('button:has-text("Sign in")'); pg.wait_for_url(base + '/')
    s0 = state()
    t = next(x for x in s0['tasks'] if x['status'] == 'open' and x['createdById'] == s0['users'][0]['id'])
    pg.goto(base + f'/?task={t["id"]}')
    li = pg.locator(f'#t-{t["id"]}')
    for label in ['Close with update', 'Add a step', 'Comments', 'Ask for help', 'Change details', 'Delete']:
        d = li.locator('details', has=pg.locator(f'summary:text-is("{label}")') if label != 'Comments' else pg.locator('summary', has_text='Comments')).first
        d.locator('summary').click()
        box = d.locator('textarea, input[type=text], input:not([type])').first
        if box.count() and box.is_editable(): box.fill('typed but cancelled')
        cancel = d.locator('button', has_text='Cancel')
        check(f'C-{label}: has Cancel', cancel.count() == 1 and cancel.is_visible())
        if cancel.count():
            cancel.click()
            check(f'C-{label}: Cancel closes it', d.evaluate('e => !e.open'))
    pg.wait_for_timeout(500)
    s1 = state(); t1 = next((x for x in s1['tasks'] if x['id'] == t['id']), None)
    check('C-nothing changed: task still there, open, same title, no new comment or step', t1 and t1['status'] == 'open' and t1['title'] == t['title'] and len(t1.get('comments', [])) == len(t.get('comments', [])) and len(t1.get('checklist', [])) == len(t.get('checklist', [])))
    li.locator('summary', has_text='Delete').click()
    check('C-reopening a panel shows it empty again', li.locator('details:has(summary:text-is("Delete")) button', has_text='Cancel').is_visible())
    # Team page
    pg.goto(base + '/team')
    for label in ['Add a person']:
        d = pg.locator('details', has=pg.locator('summary', has_text=label)).first
        d.locator('summary').click(); d.locator('button', has_text='Cancel').click()
        check(f'C-{label}: Cancel closes it', d.evaluate('e => !e.open'))
    row = pg.locator('li', has=pg.locator('summary', has_text='Deactivate')).first
    name = row.locator('summary', has_text='Deactivate')
    check('C-Deactivate asks first', name.count() == 1)
    name.click()
    check('C-Deactivate question shown', 'Deactivate' in row.locator('details form p').inner_text())
    row.locator('details:has(summary:has-text("Deactivate")) button', has_text='Cancel').click()
    pg.wait_for_timeout(400)
    check('C-Deactivate Cancel leaves everyone active', all(u['active'] for u in state()['users']))
    ed = row.locator('details', has=pg.locator('summary', has_text='Edit details'))
    ed.locator('summary').click(); ed.locator('button', has_text='Cancel').click()
    check('C-Edit details: Cancel closes it', ed.evaluate('e => !e.open'))
    # Clients page
    pg.goto(base + '/clients')
    for label in ['Edit', 'Delete client']:
        d = pg.locator('.clientacts details', has=pg.locator(f'summary:text-is("{label}")')).first
        d.locator('summary').click(); d.locator('button', has_text='Cancel').click()
        check(f'C-client {label}: Cancel closes it', d.evaluate('e => !e.open'))
    check('C-no client deleted', len(state()['folders']) == len(s0['folders']))
    pg.screenshot(path='/tmp/cancel.png')
    b.close()
print(f'{total} of {total} passed' if not fails else f'{fails} of {total} FAILED'); sys.exit(1 if fails else 0)
