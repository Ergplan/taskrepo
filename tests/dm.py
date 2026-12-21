# Browser check of messaging on localhost: WhatsApp and Gmail links, in-app message, read receipts. Generated test values only.
import os, re, secrets
from urllib.parse import unquote
from playwright.sync_api import sync_playwright

base, code = os.environ["BASE"], os.environ["SETUP_CODE"]
pw1, pw2 = secrets.token_urlsafe(12), secrets.token_urlsafe(12)
fails = 0
def check(label, ok, extra=""):
    global fails
    fails += 0 if ok else 1
    print(("PASS  " if ok else "FAIL  ") + label + ("" if ok else "  " + str(extra)))

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    def person(theme):
        ctx = browser.new_context(viewport={"width": 1280, "height": 900})
        ctx.add_cookies([{"name": "jw_theme", "value": theme, "url": base}])
        ctx.add_init_script("window.__opened = []; window.open = (url) => { window.__opened.push(url); return null; };")
        return ctx.new_page()
    asha, ravi = person("day"), person("night")

    asha.goto(base + "/setup")
    for name, value in [("code", code), ("name", "Asha Verma"), ("email", "asha@example.test"), ("password", pw1), ("confirm", pw1)]:
        asha.fill(f"[name={name}]", value)
    asha.click("text=Create admin account")
    asha.wait_for_url(base + "/")
    asha.goto(base + "/team")
    asha.click("summary:has-text('Add a person')")
    form = asha.locator("form:has-text('Add person')")
    form.locator("[name=name]").fill("Ravi Kumar")
    form.locator("[name=email]").fill("ravi@example.test")
    form.locator("[name=phone]").fill("+91 98765 43210")
    form.locator("text=Add person").click()
    asha.wait_for_selector(".notice")
    link = asha.locator(".invite input").input_value()
    ravi.goto(link)
    ravi.fill("[name=password]", pw2)
    ravi.fill("[name=confirm]", pw2)
    ravi.click("text=Save password and sign in")
    ravi.wait_for_url(base + "/")

    asha.goto(base + "/?layout=list")
    asha.click("summary:has-text('Assign a task')")
    form = asha.locator("form:has-text('Assign task')")
    form.locator("[name=title]").fill("Review open access savings sheet")
    form.locator("[name=assigneeId]").select_option(label="Ravi Kumar")
    import datetime; DUE = datetime.date.today() + datetime.timedelta(days=10)
    form.locator("[name=due]").fill(DUE.isoformat())
    # a fresh copy has no clients yet, and a client is required: add Haldiram from the picker
    form.locator("[name=project]").select_option("__new")
    form.locator("[name=newClient]").fill("Haldiram")
    form.locator("text=Assign task").click()
    asha.wait_for_selector(".notice")
    check("assign form closes after assigning", asha.locator("form:has-text('Assign task')").is_hidden())

    ravi.goto(base + "/?layout=list")
    ravi.click("summary:has-text('Ask for help')")
    ask = ravi.locator("form:has-text('Open in WhatsApp')")
    check("assignee is offered the assigner by default", ask.locator("[name=toId] option:checked").inner_text() == "Asha Verma")
    ask.locator("[name=text]").fill("Which month's bills should I use for the baseline?")
    ask.locator("text=Open in WhatsApp").click()
    ask.locator("text=Open in Gmail").click()
    opened = ravi.evaluate("window.__opened")
    wa, mail = unquote(opened[0]), unquote(opened[1])
    check("WhatsApp opens with the message and task link (no number saved for Asha, so no number in the link)", wa.startswith("https://wa.me/?text=Which month's bills") and f"Task: Review open access savings sheet (Due {DUE.day} {DUE.strftime('%b')})" in wa and re.search(r"/\?task=[0-9a-f]{12}$", wa), wa)
    check("Gmail opens addressed to the teammate with subject and message", mail.startswith("https://mail.google.com/mail/?view=cm&fs=1&to=asha@example.test&su=Help needed: Review open access savings sheet&body=Which month's bills"), mail)
    ravi.screenshot(path="/tmp/shot-ask.png")
    ask.locator("text=Send message").click()
    ravi.wait_for_selector(".notice")
    check("in-app message sent", "Message sent." in ravi.locator(".notice").inner_text())

    asha.goto(base + "/?layout=list")
    try: asha.wait_for_function("document.title.startsWith('(1)')", timeout=5000)  # the tab title is set once the page has loaded
    except Exception: pass
    check("recipient sees the unread badge and tab title", asha.locator(".nav .badge").inner_text() == "1" and asha.title() == "(1) jouleWise Tasks", asha.title())
    asha.click(".nav a:has-text('Messages')")
    asha.wait_for_url(base + "/messages")
    asha.wait_for_selector(".talk li")
    asha.wait_for_function("document.querySelectorAll('.badge').length === 0", timeout=8000)
    check("opening the conversation marks it read", asha.locator("h1").inner_text() == "No unread messages." and asha.title() == "jouleWise Tasks", asha.title())
    asha.locator(".thread [name=text]").fill("Use April to September. I have added the folder link to the task.")
    asha.locator(".thread >> text=Send message").click()
    asha.wait_for_selector(".talk li.me")
    asha.locator(".thread >> text=WhatsApp").click()
    check("WhatsApp button in a conversation goes to the saved number", asha.evaluate("window.__opened")[0].startswith("https://wa.me/919876543210?text="), asha.evaluate("window.__opened"))
    asha.screenshot(path="/tmp/shot-messages-day.png")
    ravi.goto(base + "/messages")
    ravi.wait_for_function("!document.querySelector('.nav a[href=\"/messages\"] .badge') && !document.querySelector('.talk .badge')", timeout=8000)
    check("sender sees their message marked seen", ", seen" in ravi.locator(".talk li.me small").first.inner_text(), ravi.locator(".talk li.me small").first.inner_text())
    ravi.screenshot(path="/tmp/shot-messages-night.png")
    ravi.set_viewport_size({"width": 390, "height": 800})
    ravi.goto(base + "/?layout=list")
    ravi.screenshot(path="/tmp/shot-mobile.png")
    browser.close()
print("\n%d FAILED" % fails if fails else "\nAll browser checks passed")
