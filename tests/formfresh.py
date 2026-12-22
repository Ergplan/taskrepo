# A task's Change details form shows the task's own person and client after going back or reloading, never values
# the browser refills from an unsaved change (localhost, test values).
import json, sys
from playwright.sync_api import sync_playwright
who=json.load(open('/tmp/seed.json')); base='http://localhost:3111'
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    pg=b.new_page(viewport={'width':1366,'height':900})
    pg.goto(base+'/login'); pg.fill('[name=email]',who['email']); pg.fill('[name=password]',who['password']); pg.click('button:has-text("Sign in")'); pg.wait_for_url(base+'/')
    pg.goto(base+'/?layout=list'); pg.wait_for_selector('li.task')
    c=pg.locator('li.task').nth(2); tid=c.get_attribute('id')
    f=c.locator('form:has(button:has-text("Save changes"))')
    before=(f.locator('[name=assigneeId]').input_value(), f.locator('[name=project]').input_value())
    c.locator('summary',has_text='Change details').click()
    f.locator('[name=project]').select_option(index=1); f.locator('[name=assigneeId]').select_option(index=1)
    c.locator('summary',has_text='Change details').click()  # close without saving or Cancel
    pg.goto(base+'/clients'); pg.wait_for_timeout(500); pg.go_back(); pg.wait_for_timeout(1200)
    f=pg.locator('#'+tid).locator('form:has(button:has-text("Save changes"))')
    after=(f.locator('[name=assigneeId]').input_value(), f.locator('[name=project]').input_value())
    ok1 = after == before; print(('PASS' if ok1 else 'FAIL') + '  R01 after going back the form shows the task as saved', before, after)
    pg.reload(); pg.wait_for_timeout(1200)
    f=pg.locator('#'+tid).locator('form:has(button:has-text("Save changes"))')
    after=(f.locator('[name=assigneeId]').input_value(), f.locator('[name=project]').input_value())
    ok2 = after == before; print(('PASS' if ok2 else 'FAIL') + '  R02 after a reload too', after)
    b.close()
print('2 of 2 passed' if ok1 and ok2 else 'FAILED'); sys.exit(0 if ok1 and ok2 else 1)
