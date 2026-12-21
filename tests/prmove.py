# Proposals kept in the old chat database are brought over to file storage once that database answers (localhost, test values).
import json, os, sys, subprocess
from playwright.sync_api import sync_playwright
base = os.environ['BASE']; who = json.load(open('/tmp/seed.json')); mode = os.environ.get('MODE', 'import')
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
    pg.goto(base + '/proposals')
    if mode == 'import':
        items = pg.locator('.pr-list li').all_inner_texts()
        check('M01 the proposal saved in the old database shows in the list', len(items) == 1 and 'Old Haldiram offer' in items[0] and 'JW/H/2026-27/004' in items[0], items)
        pg.click('.pr-list a'); pg.wait_for_selector('.pr-stage')
        check('M02 it opens with its stage', pg.locator('.pr-stage').count() == 1)
        pg.goto(base + '/proposals/blocks')
        check('M03 the block library edited in the old database came over', '₹9,99,000 per state' in pg.locator('.pr-blockrow', has_text='RE100 roadmap').inner_text())
        pg.goto(base + '/proposals/new?client=Haldiram'); pg.locator('.pr-tick', has_text='RE100 roadmap').locator('input').check(); pg.click('button:has-text("Make the proposal")'); pg.wait_for_selector('.pr-stage')
        check('M04 numbering carries on after the old proposals', 'JW/H/2026-27/005' in pg.inner_text('.pr-ref'), pg.inner_text('.pr-ref'))
    else:
        check('D01 with the database refusing, Proposals still opens', 'No proposals yet' in pg.inner_text('.pr-empty'))
        pg.click('text=New proposal'); pg.locator('.pr-tick', has_text='IEX approvals').locator('input').check()
        pg.select_option('select[name=project]', 'Haldiram'); pg.click('button:has-text("Make the proposal")'); pg.wait_for_selector('.pr-stage')
        check('D02 and a proposal can be made and saved', pg.locator('.pr-stage').count() == 1)
        r = pg.request.get(pg.url.replace('/proposals/', '/api/proposals/') + '/docx')
        check('D03 and downloaded as Word', r.status == 200 and len(r.body()) > 5000, r.status)
    b.close()
print(f'{total} of {total} passed' if not fails else f'{fails} of {total} FAILED'); sys.exit(1 if fails else 0)
