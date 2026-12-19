# Extra screenshots of one look at chosen scroll positions (localhost only).
import json, os, sys
from playwright.sync_api import sync_playwright
who = json.load(open('/tmp/seed.json')); base = os.environ['BASE']; theme = os.environ.get('THEME', 'pop')
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    c = b.new_context(viewport={'width': 1280, 'height': 900})
    c.add_cookies([{'name': 'jw_theme', 'value': theme, 'url': base}])
    pg = c.new_page(); pg.goto(base + '/login')
    pg.fill('[name=email]', who['email']); pg.fill('[name=password]', who['password'])
    pg.click("button:has-text('Sign in')"); pg.wait_for_url(base + '/'); pg.wait_for_load_state('networkidle')
    pg.mouse.move(640, 880); pg.wait_for_timeout(9000)
    pg.screenshot(path=f'/tmp/p-{theme}-top.jpg', type='jpeg', quality=80)
    for i, path in enumerate(sys.argv[1:]):
        pg.goto(base + path); pg.wait_for_load_state('networkidle')
        pg.locator('.shelf').scroll_into_view_if_needed(); pg.mouse.wheel(0, 300 if i else 120); pg.wait_for_timeout(400)
        pg.screenshot(path=f'/tmp/p-{theme}-{i}.jpg', type='jpeg', quality=80)
    b.close()
