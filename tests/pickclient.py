# The client box of "Assign a task" follows the client in view, also when moving between clients in the left menu.
import json, os, sys
from playwright.sync_api import sync_playwright
B = os.environ.get('BASE', 'http://localhost:3111'); who = json.load(open('/tmp/seed.json')); fails = 0
def check(label, ok, extra=''):
    global fails
    fails += 0 if ok else 1
    print(('PASS  ' if ok else 'FAIL  ') + label + ('' if ok else '  ' + str(extra)))
with sync_playwright() as p:
    br = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = br.new_page(viewport={'width': 1366, 'height': 900})
    pg.goto(B + '/login'); pg.fill('[name=email]', who['email']); pg.fill('[name=password]', who['password']); pg.click("button:has-text('Sign in')"); pg.wait_for_url(B + '/')
    links = pg.locator('.side .shelf a[data-client]')
    names = [n for n in links.evaluate_all('els => els.map(e => e.dataset.client)') if n and not n.startswith('_')][:3]
    sel = '.toolbar details select[name=project]'
    for i, name in enumerate(names):
        pg.locator(f'.side .shelf a[data-client="{name}"]').click()
        pg.wait_for_function(f"new URLSearchParams(location.search).get('project') === {json.dumps(name)}")
        pg.wait_for_function(f"document.querySelector('.toolbar summary')?.textContent.includes({json.dumps(name)})")
        if not pg.locator('.toolbar details[open]').count(): pg.click('.toolbar summary')
        got = pg.locator(sel).input_value()
        check(f'K0{i+1} inside {name}, the new task form starts on {name}', got == name, got)
        if i == 0 and len(names) > 1:
            pg.locator(sel).select_option(names[1])  # pick another client by hand, then move on
    pg.click('.nav a[href="/"]'); pg.wait_for_url(B + '/')
    if not pg.locator('.toolbar details[open]').count(): pg.click('.toolbar summary')
    check('K04 back on all tasks, the box asks to choose a client', pg.locator(sel).input_value() == '', pg.locator(sel).input_value())
    br.close()
print('all passed' if not fails else f'{fails} FAILED'); sys.exit(1 if fails else 0)
