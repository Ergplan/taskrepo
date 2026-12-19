# Screenshots of both looks on a seeded local copy (localhost only).
import json, os
from playwright.sync_api import sync_playwright
who = json.load(open('/tmp/seed.json')); base = os.environ['BASE']
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    for theme in os.environ.get('THEMES', 'pop sun night day').split():
        for label, size in [('desktop', (1280, 900)), ('phone', (390, 844))]:
            c = b.new_context(viewport={'width': size[0], 'height': size[1]})
            c.add_cookies([{'name': 'jw_theme', 'value': theme, 'url': base}])
            pg = c.new_page(); pg.goto(base + '/login')
            pg.fill('[name=email]', who['email']); pg.fill('[name=password]', who['password'])
            if label == 'desktop': pg.screenshot(path=f'/tmp/s-login-{theme}.jpg', type='jpeg', quality=80)
            pg.click("button:has-text('Sign in')"); pg.wait_for_url(base + '/'); pg.wait_for_load_state('networkidle')
            pg.screenshot(path=f'/tmp/s-{theme}-{label}.jpg', type='jpeg', quality=80)
            if label == 'desktop':
                pg.click("summary:has-text('Close with update') >> nth=0"); pg.mouse.wheel(0, 420); pg.wait_for_timeout(300)
                pg.screenshot(path=f'/tmp/s-{theme}-open.jpg', type='jpeg', quality=80)
                for path in ['team', 'account', 'messages']:
                    pg.goto(base + '/' + path); pg.wait_for_load_state('networkidle')
                    pg.screenshot(path=f'/tmp/s-{theme}-{path}.jpg', type='jpeg', quality=80)
            c.close()
    b.close()
