# Screenshots of the new look on a seeded local copy (localhost only).
import json, os
from playwright.sync_api import sync_playwright
who = json.load(open('/tmp/seed.json')); base = os.environ['BASE']
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    for label, size in [('desk', (1366, 900)), ('phone', (390, 844))]:
        c = b.new_context(viewport={'width': size[0], 'height': size[1]})
        pg = c.new_page(); pg.goto(base + '/login')
        if label == 'desk': pg.screenshot(path='/tmp/c-login.jpg', type='jpeg', quality=75)
        pg.fill('[name=email]', who['email']); pg.fill('[name=password]', who['password'])
        pg.click("button:has-text('Sign in')"); pg.wait_for_url(base + '/'); pg.wait_for_load_state('networkidle'); pg.wait_for_timeout(600)
        pg.screenshot(path=f'/tmp/c-{label}-top.jpg', type='jpeg', quality=75)
        pg.locator('.duo').scroll_into_view_if_needed(); pg.wait_for_timeout(200)
        pg.screenshot(path=f'/tmp/c-{label}-duo.jpg', type='jpeg', quality=75)
        pg.locator('.wall').scroll_into_view_if_needed(); pg.mouse.wheel(0, 250); pg.wait_for_timeout(300)
        pg.screenshot(path=f'/tmp/c-{label}-wall.jpg', type='jpeg', quality=75)
        if label == 'desk':
            pg.goto(base + '/?layout=list'); pg.wait_for_load_state('networkidle')
            pg.locator('.list').scroll_into_view_if_needed(); pg.wait_for_timeout(300)
            pg.screenshot(path='/tmp/c-list.jpg', type='jpeg', quality=75)
            pg.goto(base + '/account'); pg.wait_for_load_state('networkidle'); pg.locator('#claude').scroll_into_view_if_needed()
            pg.screenshot(path='/tmp/c-account.jpg', type='jpeg', quality=75)
            pg.goto(base + '/activity'); pg.wait_for_load_state('networkidle')
            pg.screenshot(path='/tmp/c-activity.jpg', type='jpeg', quality=75)
        c.close()
    b.close()
