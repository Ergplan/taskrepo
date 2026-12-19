# Board checks on a seeded local copy (localhost only): Change details on a note moves a task to another client; Cancel closes the
# assign form; every note says who assigned it.
import json, os, sys, time
from playwright.sync_api import sync_playwright
base = os.environ['BASE']; who = json.load(open('/tmp/seed.json')); data = os.environ['DATA_DIR'] + '/state.json'
fails = 0
def check(name, ok, detail=''):
    global fails
    print(('PASS  ' if ok else 'FAIL  ') + name + ('' if ok else f'  {detail}')); fails += 0 if ok else 1
def state(): return json.load(open(data))
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1366, 'height': 900})
    pg.goto(base + '/login'); pg.fill('[name=email]', who['email']); pg.fill('[name=password]', who['password'])
    pg.click('button:has-text("Sign in")'); pg.wait_for_url(base + '/')
    pg.goto(base + '/?layout=board')
    # who assigned
    first = pg.locator('.client-col[data-client="Haldiram"] .note').first
    check('G01 a sticky note shows who assigned it', 'Assigned by' in first.inner_text(), first.inner_text())
    # no dragging any more: every note an admin or its creator can change has a Change details button
    check('G02 notes can no longer be dragged', first.get_attribute('draggable') is None and pg.locator('.wallhint').count() == 0)
    btn = first.locator('a.notedit')
    check('G03 the note has a Change details button', btn.count() == 1 and btn.inner_text().strip() == 'Change details')
    count = lambda name: sum(1 for x in state()['tasks'] if x['project'] == name)
    before = (count('Haldiram'), count('BRPL'))
    tid = first.get_attribute('data-id')
    btn.click(); pg.wait_for_url(lambda u: 'edit=1' in u)
    form = pg.locator(f'#t-{tid} details[open] form.grid')
    check('G04 it opens the task with its details form already open', form.count() == 1 and form.is_visible())
    form.locator('select[name=project]').select_option('BRPL')
    form.locator('button', has_text='Save changes').click()
    pg.wait_for_function(f'() => !location.search.includes("edit=1") || document.querySelector(".notice")', timeout=8000)
    pg.wait_for_timeout(500)
    moved = next(x for x in state()['tasks'] if x['id'] == tid)
    check('G05 the task is now under that client, and only that one moved', moved['project'] == 'BRPL' and (count('Haldiram'), count('BRPL')) == (before[0] - 1, before[1] + 1), (before, count('Haldiram'), count('BRPL')))
    pg.goto(base + '/?layout=board')
    check('G06 the note shows in its new column', pg.locator(f'.client-col[data-client="BRPL"] #t-{tid}').count() == 1)
    pg.goto(base + '/?layout=list')
    li = pg.locator('.list > li.task').first
    acts = li.locator('.acts > details > summary, .acts > form button').all_inner_texts()
    check('G07 in the list every open task has Change details second, after Close with update', 'Change details' in acts[:2], acts)
    pg.goto(base + f'/?task={tid}')
    check('G07b opening a task without edit=1 keeps the form closed', pg.locator(f'#t-{tid} details[open]').count() == 0)
    # cancel
    pg.goto(base + '/')
    pg.locator('summary', has_text='Assign a task').click()
    form = pg.locator('form').filter(has=pg.locator('button', has_text='Assign task'))
    form.locator('[name=title]').fill('Typed then cancelled')
    form.locator('button', has_text='Cancel').click()
    check('G08 Cancel closes the assign form', form.is_hidden())
    pg.locator('summary', has_text='Assign a task').click()
    check('G09 and clears what was typed', form.locator('[name=title]').input_value() == '')
    check('G10 nothing was assigned', not any(x['title'] == 'Typed then cancelled' for x in state()['tasks']))
    pg.locator('summary', has_text='+ New client').click()
    nc = pg.locator('.newclient form'); nc.locator('[name=name]').fill('Never added')
    nc.locator('button', has_text='Cancel').click()
    check('G11 Cancel also closes New client', nc.is_hidden() and not any(f['name'] == 'Never added' for f in state()['folders']))
    # a member cannot drag
    ctx = b.new_context(); m = ctx.new_page()
    link = None
    pg.goto(base + '/team')
    for a in pg.locator('input[readonly], code').all():
        v = a.input_value() if a.evaluate('e => e.tagName') == 'INPUT' else a.inner_text()
        if '/invite/' in v: link = v[v.index('/invite/'):].split()[0]; break
    if link:
        m.goto(base + link); m.fill('[name=password]', 'memberpw1'); m.fill('[name=confirm]', 'memberpw1')
        m.click('button:has-text("Save password")'); m.wait_for_url(base + '/')
        m.goto(base + '/?layout=board')
        check('G12 a member sees no Change details on notes they did not create', all(n.locator('a.notedit').count() == 0 for n in m.locator('.note').all() if 'Assigned by Member' not in n.inner_text()) and m.locator('.note').count() > 0)
    else:
        check('G12 a member sees no Change details on notes they did not create', False, 'no sign-in link found on Team page')
    b.close()
print(f'{13 - fails} of 13 passed' if not fails else f'{fails} FAILED')
sys.exit(1 if fails else 0)
