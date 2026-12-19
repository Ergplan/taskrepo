# Three people at once on a local copy: admin Asha, members Ravi and Tara, each in their own browser.
# Ravi adds clients and tasks; Tara and Asha work through every button. After each button the task must stay
# within 40 px of where it was, with no script errors and no sideways scrolling.
import csv, io, json, os, re, secrets, datetime
from playwright.sync_api import sync_playwright
from PIL import Image

BASE, CODE, DATA = os.environ["BASE"], os.environ["SETUP_CODE"], os.environ["DATA_DIR"]
IST = datetime.timezone(datetime.timedelta(hours=5, minutes=30))
day = lambda n: (datetime.datetime.now(IST).date() + datetime.timedelta(days=n)).isoformat()
pw = {n: secrets.token_urlsafe(12) for n in ["asha", "ravi", "tara"]}
fails, count, errors = [], [0], []

def check(cid, ok, why=""):
    count[0] += 1
    print(("PASS  " if ok else "FAIL  ") + cid + ("" if ok else f"  <- {why}"), flush=True)
    if not ok: fails.append(cid)

def state():
    return json.load(open(DATA + "/state.json"))

def tid(title):
    return next(t["id"] for t in reversed(state()["tasks"]) if t["title"] == title and t["status"] == "open") if any(t["title"] == title and t["status"] == "open" for t in state()["tasks"]) else next(t["id"] for t in reversed(state()["tasks"]) if t["title"] == title)

logo = "/tmp/haldiram-logo.png"
Image.new("RGB", (64, 64), (200, 120, 60)).save(logo)

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])

    def person(name, layout="list"):
        ctx = browser.new_context(viewport={"width": 1280, "height": 900}, accept_downloads=True)
        ctx.add_cookies([{"name": "jw_layout", "value": layout, "url": BASE}])
        ctx.add_init_script("try { localStorage.setItem('jw_bug', 'off') } catch (e) {}")
        ctx.add_init_script("window.open = () => null;")
        page = ctx.new_page()
        page.set_default_timeout(10000)
        page.on("pageerror", lambda e: errors.append(f"{name}: {e}"))
        page.on("response", lambda r: r.status >= 400 and errors.append(f"{name}: {r.status} {r.url}"))
        page.on("console", lambda m: m.type == "error" and "favicon" not in m.text and errors.append(f"{name}: {m.text} at {m.location.get('url')} on {page.url}"))
        return page

    asha, ravi, tara = person("asha"), person("ravi", "board"), person("tara")

    def go(page, path="/"):
        page.goto(BASE + path); page.wait_for_load_state("networkidle")

    def mark(page):
        page.evaluate("document.querySelectorAll('.notice').forEach(n => n.setAttribute('data-old', '1'))")

    def done(page, text=None):
        page.locator(".notice:not([data-old])").first.wait_for()
        page.wait_for_timeout(350)
        if text: assert text in page.locator(".notice").first.inner_text(), page.locator(".notice").first.inner_text()

    def kept(page, task_id, press, cid, note=None):
        """Scroll the task to the middle of the screen, press a button in it, then check it is still where it was."""
        li = page.locator(f"#t-{task_id}")
        li.evaluate("el => window.scrollTo(0, el.getBoundingClientRect().top + scrollY - 300)")
        page.wait_for_timeout(150)
        before = li.evaluate("el => el.getBoundingClientRect().top")
        mark(page)
        press(li)
        done(page, note)
        if page.locator(f"#t-{task_id}").count():
            after = page.locator(f"#t-{task_id}").evaluate("el => el.getBoundingClientRect().top")
            if abs(after - before) > 40:
                page.wait_for_timeout(1500)
                print("   later:", page.locator(f"#t-{task_id}").evaluate("el => el.getBoundingClientRect().top"), "scrollY", page.evaluate("scrollY"), "height", page.evaluate("document.documentElement.scrollHeight"))
            at_end = page.evaluate("scrollY >= document.documentElement.scrollHeight - innerHeight - 2")
            check(cid, (abs(after - before) <= 40 or at_end) and page.evaluate("scrollY") > 0, f"moved {before:.0f} -> {after:.0f}, scrollY {page.evaluate('scrollY')}")
        else:
            check(cid, page.evaluate("scrollY") > 0, "task gone and page jumped to the top")

    # --- setup: Asha makes the site, adds Ravi and Tara; they accept their links in their own browsers
    go(asha, "/setup")
    for k, v in [("code", CODE), ("name", "Asha Verma"), ("email", "asha@example.test"), ("password", pw["asha"]), ("confirm", pw["asha"])]:
        asha.fill(f"[name={k}]", v)
    asha.locator("button", has_text="Create admin account").click(); asha.wait_for_url(BASE + "/")
    for name in ["Ravi Kumar", "Tara Singh"]:
        go(asha, "/team")
        asha.locator("summary", has_text="Add a person").click()
        asha.fill("form.grid [name=name]", name); asha.fill("form.grid [name=email]", name.split()[0].lower() + "@example.test")
        asha.locator("button", has_text="Add person").click(); done(asha, "Added")
    for page, who in [(ravi, "ravi"), (tara, "tara")]:
        token = next(u["invite"] for u in state()["users"] if u["email"] == f"{who}@example.test")
        go(page, f"/invite/{token}")
        page.fill("[name=password]", pw[who]); page.fill("[name=confirm]", pw[who])
        page.locator("button", has_text="Save password and sign in").click(); page.wait_for_url(BASE + "/")
    check("P01 three people signed in at once", all(p.locator(".nav").count() for p in [asha, ravi, tara]))

    # --- Ravi adds two clients, one with a logo and one without
    def new_client(name, with_logo):
        go(ravi)
        ravi.locator("summary", has_text="+ New client").click()
        ravi.fill(".newclient [name=name]", name)
        if with_logo: ravi.set_input_files(".newclient [name=logo]", logo)
        ravi.locator(".newclient button", has_text="Add client").click(); done(ravi, f"{name} added")
    new_client("Haldiram", True); new_client("BRPL", False)
    folders = {f["name"]: f for f in state()["folders"]}
    check("P02 member can add a client with a logo", folders["Haldiram"]["logo"] > 0 and folders["Haldiram"]["byId"])
    ravi.wait_for_timeout(1500)
    check("P03 a client without a logo gets one made", {f["name"]: f for f in state()["folders"]}["BRPL"]["logo"] > 0)

    def assign(project, title, who, due="", repeat="", steps=""):
        go(ravi, "/?project=" + project)
        ravi.locator("summary", has_text="Assign a task").click()
        form = ravi.locator(".toolbar form")
        check(f"P04 assign form is prefilled with {project}", form.locator("[name=project]").input_value() == project)
        form.locator("[name=title]").fill(title)
        sel = form.locator("[name=assigneeId]")
        sel.select_option(label=next(l for l in sel.locator("option").all_inner_texts() if l == who or l.startswith(who + " (")))
        if due: form.locator("[name=due]").fill(due)
        if repeat: form.locator("[name=repeat]").select_option(repeat)
        if steps: form.locator("[name=steps]").fill(steps)
        form.locator("button", has_text="Assign task").click(); done(ravi, "Task assigned")
    assign("Haldiram", "Bill check A-11", "Tara Singh", day(1), steps="Collect bills\nCheck tariff")
    assign("Haldiram", "Weekly OA report", "Tara Singh", day(2), repeat="weekly")
    assign("BRPL", "DR bid draft", "Tara Singh", day(-1))
    assign("BRPL", "Spare note", "Ravi Kumar", day(5))

    # --- board: notes sit under each client's logo
    go(ravi)
    cols = {c.locator(".client-name").inner_text(): c for c in ravi.locator(".client-col").all()}
    check("P05 board has a column per client", "Haldiram" in cols and "BRPL" in cols, list(cols))
    check("P06 each column shows the client logo", all(cols[n].locator("header img.logo").count() == 1 for n in ["Haldiram", "BRPL"]))
    check("P07 notes sit under their own client", cols["Haldiram"].locator(".note").count() == 2 and cols["BRPL"].locator(".note").count() == 2)

    # --- Tara works her tasks in the list, every button keeping her place
    bill = tid("Bill check A-11")
    go(tara, "/?view=mine")
    kept(tara, bill, lambda li: li.locator("button", has_text="Start").click(), "P08 Start keeps the place", "Saved")
    check("P09 Start marks it in progress", tara.locator(f"#t-{bill} .chip", has_text="In progress").count() == 1)
    kept(tara, bill, lambda li: li.locator("button.tickbox").first.click(), "P10 ticking a step keeps the place")
    check("P11 step is ticked", state()["tasks"][[t["id"] for t in state()["tasks"]].index(bill)]["checklist"][0]["done"])
    def add_step(li):
        li.locator("summary", has_text="Add a step").click(); li.locator(".addstep [name=text]").fill("Send note"); li.locator("button", has_text="Add step").click()
    kept(tara, bill, add_step, "P12 adding a step keeps the place", "Step added")
    kept(tara, bill, lambda li: li.locator("button.x").last.click(), "P13 removing a step keeps the place", "Step removed")
    def comment(li):
        li.locator("summary", has_text="Comments").click(); li.locator("details:has(summary:has-text('Comments')) textarea[name=text]").fill("Bills collected for March"); li.locator("button", has_text="Post comment").click()
    kept(tara, bill, comment, "P14 commenting keeps the place", "Comment posted")
    def ask(li):
        li.locator("summary", has_text="Ask for help").click(); li.locator("select[name=toId]").select_option(label="Ravi Kumar")
        li.locator("textarea[placeholder^='Say where']").fill("Which tariff order applies?"); li.locator("button", has_text="Send message").click()
    kept(tara, bill, ask, "P15 Ask for help keeps the place", "Message sent")
    href = tara.locator(f"#t-{bill} a", has_text="Ask Claude").get_attribute("href")
    check("P16 Ask Claude opens a prefilled Claude chat", href.startswith("https://claude.ai/new?q=") and "Bill%20check%20A-11" in href)
    def close(li):
        li.locator("summary", has_text="Close with update").click(); li.locator("textarea[name=update]").fill("Checked, two errors found"); li.locator("button", has_text="Close task").click()
    kept(tara, bill, close, "P17 closing keeps the page in place", "Task closed")
    weekly = tid("Weekly OA report")
    kept(tara, weekly, close, "P18 closing a repeating task keeps the place", "The next one is open")
    nxt = [t for t in state()["tasks"] if t["title"] == "Weekly OA report" and t["status"] == "open"]
    check("P19 the next weekly task opens a week later", len(nxt) == 1 and nxt[0]["due"] == (datetime.date.fromisoformat(day(2)) + datetime.timedelta(days=7)).isoformat())

    # --- Ravi sees the help message and the Activity; rates; Asha gives a shout-out
    go(ravi)
    check("P20 Ravi has a message badge", ravi.locator(".nav a[href='/messages'] .badge").count() == 1)
    check("P21 Ravi has an Activity badge", ravi.locator(".nav a[href='/activity'] .badge").count() == 1)
    go(ravi, "/activity"); ravi.wait_for_timeout(800); go(ravi, "/activity")
    check("P22 opening Activity clears its badge", ravi.locator(".nav a[href='/activity'] .badge").count() == 0)
    go(ravi, "/?view=closed")
    check("P23 a member sees no shout-out button", ravi.locator(f"#t-{bill} summary", has_text="shout-out").count() == 0)
    def rate(li):
        li.locator("summary", has_text="Rate this work").click(); li.locator("input[name=stars][value='5']").check(); li.locator("button", has_text="Save rating").click()
    kept(ravi, bill, rate, "P24 rating keeps the place", "Rating saved")
    go(asha, "/?view=closed")
    def shout(li):
        li.locator("summary", has_text="Give a shout-out").click(); li.locator("input[name=note]").fill("Found the billing errors fast"); li.locator("button", has_text="Post shout-out").click()
    kept(asha, bill, shout, "P25 admin shout-out keeps the place", "Shout-out posted")
    go(tara)
    check("P26 the whole team sees the shout-out", "Found the billing errors fast" in tara.locator(".shout").inner_text())

    # --- heat map and the four numbers
    go(tara, "/")
    tara.locator(".grid12 a.cell").first.click(); tara.wait_for_url(re.compile("day="), timeout=8000)
    check("P27 a day on the heat map opens that day's finished tasks", "day=" + day(0) in tara.url and tara.locator(f"#t-{bill}").count() == 1, tara.url)
    go(tara, "/")
    tara.locator(".fact", has_text="On time").click(); tara.wait_for_url(re.compile("when=ontime"), timeout=8000)
    check("P28 the On time number opens the on-time list", "when=ontime" in tara.url and tara.locator(f"#t-{bill}").count() == 1)
    go(tara, "/")
    tara.locator(".fact", has_text="Overdue now").click(); tara.wait_for_url(re.compile("view=late"), timeout=8000)
    check("P29 the Overdue number opens overdue tasks", "view=late" in tara.url and tara.locator("li.task h2", has_text="DR bid draft").count() == 1)

    # --- Ravi edits and reopens; Asha deletes
    dr = tid("DR bid draft")
    go(ravi, "/?view=given&layout=list")
    def edit(li):
        li.locator("summary", has_text="Change details").click(); li.locator("[name=title]").fill("DR bid draft v2"); li.locator("button", has_text="Save changes").click()
    kept(ravi, dr, edit, "P30 editing keeps the place", "Task updated")
    go(ravi, "/?view=closed")
    kept(ravi, bill, lambda li: li.locator("button", has_text="Reopen").click(), "P31 reopening keeps the page in place", "Task reopened")
    go(asha, "/?layout=list")
    def delete(li):
        li.locator("summary", has_text="Delete").click(); li.locator("button", has_text="Delete task").click()
    kept(asha, dr, delete, "P32 deleting keeps the page in place", "Task deleted")
    check("P33 the task is gone", not any(t["id"] == dr for t in state()["tasks"]))

    # --- CSV
    go(tara)
    with tara.expect_download() as d:
        tara.locator("a", has_text="Download CSV").click()
    rows = list(csv.reader(io.StringIO(open(d.value.path(), encoding="utf-8-sig").read())))
    check("P34 the CSV has every task with its client", rows[0][:2] == ["Task", "Client"] and any(r[0] == "Bill check A-11" and r[1] == "Haldiram" for r in rows))

    # --- client settings: only the creator or an admin; rename; remove when empty
    go(tara, "/?project=BRPL")
    check("P35 a member who did not add the client sees no settings", tara.locator("summary", has_text="Edit client").count() == 0)
    go(ravi, "/?project=BRPL")
    ravi.locator("summary", has_text="Edit client").click()
    ravi.fill("[name=rename]", "BRPL Delhi"); ravi.locator("button", has_text="Save client").click(); done(ravi, "Renamed")
    check("P36 renaming moves its tasks", any(t["project"] == "BRPL Delhi" for t in state()["tasks"]))
    spare = tid("Spare note")
    go(asha, "/?view=open&layout=list"); kept(asha, spare, delete, "P37 deleting the last task keeps the place", "Task deleted")
    go(ravi, "/?project=BRPL%20Delhi")
    ravi.locator("summary", has_text="Delete client").click(); ravi.locator(".clientdelete [name=sure]").check(); ravi.locator(".clientdelete button", has_text="Delete client").click(); done(ravi, "deleted")
    check("P38 the person who added a client can delete it", not any(f["name"] == "BRPL Delhi" for f in state()["folders"]))

    # --- every page on a phone, for all three
    for page in [asha, ravi, tara]:
        page.set_viewport_size({"width": 390, "height": 844})
    wide = []
    for page, name in [(asha, "asha"), (ravi, "ravi"), (tara, "tara")]:
        for path in ["/", "/?layout=list", "/?view=closed", "/activity", "/messages", "/account"] + (["/team"] if name == "asha" else []):
            go(page, path)
            if page.evaluate("document.documentElement.scrollWidth") > 391: wide.append(f"{name} {path}")
    check("P39 no page scrolls sideways on a phone", not wide, wide)
    check("P40 no script errors anywhere", not errors, errors[:5])
    browser.close()

print(f"\n{count[0]} checks, {count[0] - len(fails)} passed" + (f", FAILED: {' '.join(fails)}" if fails else ""))
