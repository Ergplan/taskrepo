# Screenshots of every page on a seeded local copy for the independent usability review (localhost only).
import json, os
from playwright.sync_api import sync_playwright
who = json.load(open('/tmp/seed.json')); base = os.environ['BASE']; out = '/tmp/review'
pages = [('board', '/'), ('list', '/?layout=list'), ('mine', '/?view=mine'), ('overdue', '/?view=late'), ('closed', '/?view=closed'),
         ('client', '/?project=Haldiram'), ('activity', '/activity'), ('messages', '/messages'), ('team', '/team'), ('account', '/account')]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    for vw, size in [('desktop', {'width': 1366, 'height': 900}), ('phone', {'width': 390, 'height': 844})]:
        c = b.new_context(viewport=size, device_scale_factor=1)
        pg = c.new_page()
        pg.goto(base + '/login'); pg.screenshot(path=f'{out}/{vw}-00-login.png')
        pg.fill('[name=email]', who['email']); pg.fill('[name=password]', who['password']); pg.click('button:has-text("Sign in")'); pg.wait_for_url(base + '/')
        for i, (name, path) in enumerate(pages, 1):
            pg.goto(base + path); pg.wait_for_timeout(600)
            pg.screenshot(path=f'{out}/{vw}-{i:02d}-{name}.png', full_page=(vw == 'phone' or name not in ('board', 'list')))
            if name in ('board', 'list'): pg.screenshot(path=f'{out}/{vw}-{i:02d}-{name}-full.png', full_page=True)
        # key flows: open the assign form, open one task
        pg.goto(base + '/'); pg.click("summary:has-text('Assign a task')"); pg.wait_for_timeout(300); pg.screenshot(path=f'{out}/{vw}-20-assign-form.png')
        pg.goto(base + '/?layout=list'); pg.locator('.task h2 a').first.click(); pg.wait_for_timeout(800); pg.screenshot(path=f'{out}/{vw}-21-one-task.png', full_page=True)
        c.close()
    b.close()
print('done', len(os.listdir(out)))
