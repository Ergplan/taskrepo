# Local screenshots of the app with generated sample data (localhost only).
import os, secrets, datetime
from playwright.sync_api import sync_playwright

base, code = os.environ["BASE"], os.environ["SETUP_CODE"]
pw = secrets.token_urlsafe(12)
day = lambda n: (datetime.date.today() + datetime.timedelta(days=n)).isoformat()

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    context = browser.new_context(viewport={"width": 1280, "height": 900})
    context.add_cookies([{"name": "jw_theme", "value": os.environ.get("THEME", "night"), "url": base}])
    page = context.new_page()
    page.goto(base + "/setup")
    page.fill("[name=code]", code)
    page.fill("[name=name]", "Asha Verma")
    page.fill("[name=email]", "asha@example.test")
    page.fill("[name=password]", pw)
    page.fill("[name=confirm]", pw)
    page.screenshot(path="/tmp/shot-setup.png")
    page.click("text=Create admin account")
    page.wait_for_url(base + "/")
    for name in ["Ravi Kumar", "Tara Singh"]:
        page.goto(base + "/team")
        page.click("summary:has-text('Add a person')")
        page.fill("[name=name]", name)
        page.fill("[name=email]", name.split()[0].lower() + "@example.test")
        page.click("text=Add person")
        page.wait_for_selector(".notice")
    page.screenshot(path="/tmp/shot-team.png", full_page=True)
    tasks = [
        ("Share 12 months of bills for Dasna Unit 2", "Asha Verma", "normal", day(-2), "Moon Beverages", "Upload to the shared folder and tell Ravi."),
        ("Review open access savings sheet", "Asha Verma", "high", day(1), "Haldiram", ""),
        ("Draft consortium cover letter", "Ravi Kumar", "high", day(5), "BRPL", "Two pages at most."),
        ("Update tender tracker", "Tara Singh", "low", "", "internal", ""),
    ]
    for title, who, prio, due, project, details in tasks:
        page.goto(base + "/")
        page.click("summary:has-text('Assign a task')")
        form = page.locator("form:has-text('Assign task')")
        form.locator("[name=title]").fill(title)
        form.locator("[name=details]").fill(details)
        form.locator("[name=assigneeId]").select_option(label=who + (" (me)" if who.startswith("Asha") else ""))
        form.locator("[name=priority]").select_option(prio)
        if due:
            form.locator("[name=due]").fill(due)
        form.locator("[name=project]").select_option(project)
        form.locator("text=Assign task").click()
        page.wait_for_selector(".notice")
    page.goto(base + "/")
    page.locator("summary:has-text('Close with update')").nth(1).click()
    page.screenshot(path="/tmp/shot-home.png", full_page=True)
    page.screenshot(path="/tmp/shot-fold.png")
    page.locator("[name=update]").nth(1).fill("Reviewed. Savings hold at the revised banking charges; sheet is in the shared drive.")
    page.locator("text=Close task").nth(1).click()
    page.wait_for_selector(".notice")
    page.goto(base + "/?view=closed")
    page.screenshot(path="/tmp/shot-closed.png", full_page=True)
    page.set_viewport_size({"width": 390, "height": 800})
    page.goto(base + "/")
    page.screenshot(path="/tmp/shot-mobile.png", full_page=True)
    browser.close()
print("done")
