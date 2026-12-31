# Functional and click test suite for jouleWise Tasks, run in a real browser against a local copy of the app.
# All names, emails and passwords are generated test values on localhost.
import datetime, html as htmllib, json, os, re, secrets, subprocess, time
from urllib.parse import unquote
from playwright.sync_api import sync_playwright

BASE, CODE, DATA = os.environ["BASE"], os.environ["SETUP_CODE"], os.environ["DATA_DIR"]
OUT = os.environ.get("OUT", "/tmp/suite-results.json")
results = []
pw = {name: secrets.token_urlsafe(12) for name in ["asha", "ravi", "tara", "lokesh", "meera"]}
email = {name: f"{name}@example.test" for name in pw}
ids, links, memo = {}, {}, {}
IST = datetime.timezone(datetime.timedelta(hours=5, minutes=30))
day = lambda n: (datetime.datetime.now(IST).date() + datetime.timedelta(days=n)).isoformat()


def check(ok, why=""):
    if not ok:
        raise AssertionError(why or "expected result not seen")


def case(cid, area, role, title, steps, expected):
    def run(fn):
        try:
            fn()
            status, note = "Pass", ""
        except Exception as error:  # noqa: BLE001
            status, note = "Fail", (str(error).split("\n")[0] or type(error).__name__)[:400]
        results.append({"id": cid, "area": area, "role": role, "title": title, "steps": steps, "expected": expected, "result": status, "note": note})
        print(f"{status.upper():5} {cid}  {title}" + (f"  <- {note}" if note else ""), flush=True)
        return fn
    return run


def go(page, path="/"):
    page.goto(BASE + path)
    # The filters only answer once the page's script has taken hold of them; choosing one sooner does nothing.
    page.wait_for_function("() => { const f = document.querySelector('form.filters'); return !f || Object.keys(f).some((k) => k.startsWith('__reactProps')); }", timeout=8000)
    return page


def notice(page, text, kind=""):
    page.locator(f".notice{kind}", has_text=text).first.wait_for(timeout=8000)


def row(page, title):
    return page.locator("li.task").filter(has=page.locator("h2", has_text=re.compile("^" + re.escape(title) + "$")))


def member_row(page, name):
    return page.locator("li.task").filter(has=page.locator("h2", has_text=name))


def panel(page, title, summary):
    row(page, title).locator("summary", has_text=summary).click()
    return row(page, title)


def choose(select, name):
    labels = select.locator("option").all_inner_texts()
    select.select_option(label=next(label for label in labels if label == name or label.startswith(name + " (")))


def assign(page, title, who, priority="normal", due="", project="internal", details="", path="/"):
    # A new task needs a client now; tasks that are not about a client go to "internal".
    go(page, path)
    page.locator("summary", has_text="Assign a task").click()
    form = page.locator("form").filter(has=page.locator("button", has_text="Assign task"))
    form.locator("[name=title]").fill(title)
    form.locator("[name=details]").fill(details)
    choose(form.locator("[name=assigneeId]"), who)
    form.locator("[name=priority]").select_option(priority)
    if due:
        form.locator("[name=due]").fill(due)
    form.locator("[name=project]").select_option(project)
    form.locator("button", has_text="Assign task").click()
    notice(page, "Task assigned.")


def sign_in(page, who, password=None):
    go(page, "/login")
    page.fill("[name=email]", email[who])
    page.fill("[name=password]", password or pw[who])
    page.locator("button", has_text="Sign in").click()


def raw(page, path):
    return page.context.request.get(BASE + path).text()


def forge(source_page, source_path, marker, actor_page, fields, post_path=None):
    """Send a form the way a browser without the page's own buttons would: used to test server-side permission checks."""
    forms = re.findall(r"<form[^>]*>.*?</form>", raw(source_page, source_path).replace("<!-- -->", ""), flags=re.S)
    form = next((f for f in forms if marker in f), None)
    check(form is not None, f"test could not find a form containing '{marker}' on {source_path}")
    data = {m[0]: htmllib.unescape(m[1]) for m in re.findall(r'<input type="hidden" name="([^"]*)"(?: value="([^"]*)")?', form)}
    data.update(fields)
    return htmllib.unescape(actor_page.context.request.post(BASE + (post_path or source_path), multipart=data).text()).replace("<!-- -->", "")


def state():
    with open(DATA + "/state.json") as f:
        return json.load(f)


def save_state(data):
    with open(DATA + "/state.json", "w") as f:
        json.dump(data, f)
    time.sleep(10.6)  # the app re-checks storage after 10 seconds


def task_id(title):
    return next(t["id"] for t in state()["tasks"] if t["title"] == title)


def no_overflow(page):
    return page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    dialogs = []

    def person(**kwargs):
        ctx = browser.new_context(viewport=kwargs.pop("viewport", {"width": 1280, "height": 900}), **kwargs)
        ctx.add_cookies([{"name": "jw_layout", "value": "list", "url": BASE}])
        ctx.add_init_script("try { localStorage.setItem('jw_bug', 'off') } catch (e) {}")  # the bug game has its own test  # these cases read the detailed list; the board has its own cases
        ctx.add_init_script("window.__opened = []; window.open = (url) => { window.__opened.push(url); return null; };")
        page = ctx.new_page()
        page.set_default_timeout(8000)
        page.on("dialog", lambda d: (dialogs.append(d.message), d.dismiss()))
        return page

    asha, ravi, tara, lokesh, meera, guest = person(), person(), person(), person(), person(), person()
    asha.context.grant_permissions(["clipboard-read", "clipboard-write"])

    # ---------------------------------------------------------------- A. Setup and sign-in
    @case("A01", "Setup and sign-in", "Visitor", "First visit goes to setup", "Open the site before any account exists", "Setup page is shown")
    def _():
        go(guest)
        check(guest.url.endswith("/setup") and "Set up the first admin" in guest.locator("h1").inner_text(), guest.url)

    def fill_setup(page, code, password, confirm):
        go(page, "/setup")
        for name, value in [("code", code), ("name", "Asha Verma"), ("email", "Asha@Example.test"), ("password", password), ("confirm", confirm)]:
            page.fill(f"[name={name}]", value)
        page.locator("button", has_text="Create admin account").click()

    @case("A02", "Setup and sign-in", "Visitor", "Wrong setup code is refused", "Submit setup with a wrong code", "Error shown, no account created")
    def _():
        fill_setup(asha, "0000-0000", pw["asha"], pw["asha"])
        notice(asha, "That setup code is not right.", ".bad")

    @case("A03", "Setup and sign-in", "Visitor", "Passwords must match", "Submit setup with two different passwords", "Error shown")
    def _():
        fill_setup(asha, CODE, pw["asha"], pw["asha"] + "x")
        notice(asha, "The two passwords do not match.", ".bad")

    @case("A04", "Setup and sign-in", "Visitor", "Short password is blocked", "Type a 5-character password in setup", "Form does not submit")
    def _():
        go(asha, "/setup")
        asha.fill("[name=password]", "short")
        check(not asha.locator("[name=password]").evaluate("el => el.checkValidity()"))

    @case("A05", "Setup and sign-in", "Admin", "Setup creates the first admin", "Submit setup with the right code", "Signed in on Tasks, Team link visible, email stored in lower case")
    def _():
        fill_setup(asha, CODE, pw["asha"], pw["asha"])
        asha.wait_for_url(BASE + "/")
        check("Asha, nothing is open on your plate." in asha.locator("h1").inner_text())
        # Team opens into the people; for an admin it starts with Manage the team.
        asha.locator(".nav .navteam").click()
        check(asha.locator("#teamlist .manage", has_text="Manage the team").count() == 1)
        check(state()["users"][0]["email"] == email["asha"])
        ids["asha"] = state()["users"][0]["id"]

    @case("A06", "Setup and sign-in", "Visitor", "Setup closes after first use", "Open /setup again while signed out", "Redirected to sign in")
    def _():
        go(guest, "/setup")
        check(guest.url.endswith("/login"), guest.url)

    @case("A07", "Setup and sign-in", "Visitor", "Pages need sign-in", "Open /, /team, /messages and /account while signed out", "Each redirects to sign in")
    def _():
        for path in ["/", "/team", "/messages", "/account", "/?task=abc"]:
            go(guest, path)
            check(guest.url.endswith("/login"), f"{path} -> {guest.url}")

    @case("A08", "Setup and sign-in", "Admin", "Sign out, wrong password, sign in", "Sign out, try a wrong password, then the right one", "Wrong password refused with a neutral message; right one signs in")
    def _():
        go(asha)
        asha.locator("button", has_text="Sign out").click()
        asha.wait_for_url(BASE + "/login")
        sign_in(asha, "asha", "not-the-password")
        notice(asha, "Email or password is incorrect.", ".bad")
        sign_in(asha, "asha")
        asha.wait_for_url(BASE + "/")

    @case("A09", "Setup and sign-in", "Visitor", "Tampered session is rejected", "Copy a valid session cookie and change one character", "Treated as signed out")
    def _():
        cookie = next(c for c in asha.context.cookies() if c["name"] == "jw_session")
        forged = cookie["value"][:-1] + ("A" if cookie["value"][-1] != "A" else "B")
        guest.context.add_cookies([{"name": "jw_session", "value": forged, "url": BASE}])
        go(guest)
        check(guest.url.endswith("/login"), guest.url)
        guest.context.clear_cookies()

    @case("A10", "Setup and sign-in", "Admin", "Signed-in user skips the sign-in page", "Open /login while signed in", "Redirected to Tasks")
    def _():
        go(asha, "/login")
        check(asha.url == BASE + "/", asha.url)

    # ---------------------------------------------------------------- B. Team management
    def add_person(name, mail, phone="", role="member"):
        go(asha, "/team")
        asha.locator("summary", has_text="Add a person").click()
        form = asha.locator("form").filter(has=asha.locator("button", has_text="Add person"))
        form.locator("[name=name]").fill(name)
        form.locator("[name=email]").fill(mail)
        form.locator("[name=phone]").fill(phone)
        form.locator("[name=role]").select_option(role)
        form.locator("button", has_text="Add person").click()

    def invite_link(name):
        go(asha, "/team")
        return member_row(asha, name).locator(".invite input").input_value()

    @case("B01", "Team", "Admin", "Add a member with a WhatsApp number", "Team > Add a person with name, email and a 10-digit number", "Person listed as not signed in yet, number saved with +91, sign-in link shown")
    def _():
        add_person("Ravi Kumar", email["ravi"], "98765 43210")
        notice(asha, "Added Ravi Kumar.")
        r = member_row(asha, "Ravi Kumar")
        check("Has not signed in yet" in r.inner_text() and "WhatsApp +919876543210" in r.inner_text(), r.inner_text())
        links["ravi"] = r.locator(".invite input").input_value()
        check("/invite/" in links["ravi"])

    @case("B02", "Team", "Admin", "Add-person form closes after adding", "Look at the form after B01", "Form is closed again")
    def _():
        check(asha.locator("form").filter(has=asha.locator("button", has_text="Add person")).is_hidden())

    @case("B03", "Team", "Admin", "Duplicate email is refused", "Add another person with Ravi's email", "Error shown, no second entry")
    def _():
        add_person("Ravi Again", email["ravi"].upper())
        notice(asha, "already on the team", ".bad")
        check(sum(1 for u in state()["users"] if u["email"] == email["ravi"]) == 1)

    @case("B04", "Team", "Admin", "Invalid WhatsApp number is refused", "Add a person with number 12345", "Error asks for the country code")
    def _():
        add_person("Bad Number", "bad@example.test", "12345")
        notice(asha, "country code", ".bad")
        check(not any(u["email"] == "bad@example.test" for u in state()["users"]))

    @case("B05", "Team", "Admin", "Add more people, one as admin", "Add Tara and Lokesh as members and Meera as admin", "All listed; Meera carries the Admin chip")
    def _():
        add_person("Tara S", email["tara"])
        notice(asha, "Added Tara S.")
        add_person("Lokesh Rao", email["lokesh"])
        notice(asha, "Added Lokesh Rao.")
        add_person("Meera Nair", email["meera"], "+91 91234 56789", "admin")
        notice(asha, "Added Meera Nair.")
        check("Admin" in member_row(asha, "Meera Nair").locator(".tags").inner_text())
        for who, name in [("tara", "Tara S"), ("lokesh", "Lokesh Rao"), ("meera", "Meera Nair")]:
            links[who] = member_row(asha, name).locator(".invite input").input_value()
        for user in state()["users"]:
            ids[user["email"].split("@")[0]] = user["id"]

    @case("B06", "Team", "Admin", "Copy link button", "Click Copy link beside a sign-in link", "Link is on the clipboard and the button says Copied")
    def _():
        go(asha, "/team")
        r = member_row(asha, "Lokesh Rao")
        r.locator("button", has_text="Copy link").click()
        r.locator("button", has_text="Copied").wait_for()
        check(asha.evaluate("navigator.clipboard.readText()") == links["lokesh"])

    @case("B07", "Team", "Admin", "Edit a person's name and number", "Edit details for Tara: new name and a number with country code", "Row shows the new name and number")
    def _():
        go(asha, "/team")
        r = member_row(asha, "Tara S")
        r.locator("summary", has_text="Edit details").click()
        r.locator("form [name=name]").fill("Tara Singh")
        r.locator("form [name=phone]").fill("+91 99887 76655")
        r.locator("button", has_text="Save details").click()
        notice(asha, "Details saved.")
        check("WhatsApp +919988776655" in member_row(asha, "Tara Singh").inner_text())

    @case("B08", "Team", "Admin", "Admin cannot remove own access", "Look for Deactivate / Remove admin on own row, then send that request anyway", "No such buttons on own row; forced request is refused")
    def _():
        go(asha, "/team")
        own = member_row(asha, "Asha Verma")
        check(own.locator("summary", has_text="Deactivate").count() == 0 and own.locator("button", has_text="Deactivate").count() == 0 and own.locator("button", has_text="Remove admin").count() == 0)
        out = forge(asha, "/team", 'value="deactivate"', asha, {"id": ids["asha"]})
        check("Ask another admin to change your own access." in out)
        check(next(u for u in state()["users"] if u["id"] == ids["asha"])["active"])

    @case("B09", "Team", "Admin", "Grant and remove admin access", "Make Tara admin, then remove it", "Admin chip appears and disappears")
    def _():
        go(asha, "/team")
        member_row(asha, "Tara Singh").locator("button", has_text="Make admin").click()
        notice(asha, "Saved.")
        check("Admin" in member_row(asha, "Tara Singh").locator(".tags").inner_text())
        go(asha, "/team")
        member_row(asha, "Tara Singh").locator("button", has_text="Remove admin access").click()
        notice(asha, "Saved.")
        check("Admin" not in member_row(asha, "Tara Singh").locator(".tags").inner_text())

    @case("B10", "Team", "Admin", "New sign-in link replaces the old one", "Create a new sign-in link for Tara, then open the old link", "Old link no longer works; new link is shown")
    def _():
        go(asha, "/team")
        member_row(asha, "Tara Singh").locator("button", has_text="Create new sign-in link").click()
        notice(asha, "New sign-in link ready for Tara Singh.")
        fresh = member_row(asha, "Tara Singh").locator(".invite input").input_value()
        check(fresh != links["tara"])
        go(guest, links["tara"].replace(BASE, ""))
        check("This link no longer works." in guest.locator("h1").inner_text())
        links["tara"] = fresh

    # ---------------------------------------------------------------- C. Onboarding
    def accept(page, link, password, confirm=None):
        go(page, link.replace(BASE, ""))
        page.fill("[name=password]", password)
        page.fill("[name=confirm]", confirm or password)
        page.locator("button", has_text="Save password and sign in").click()

    @case("C01", "Onboarding", "Member", "Invite page names the person", "Open Ravi's sign-in link", "Greets Ravi and shows his email")
    def _():
        go(ravi, links["ravi"].replace(BASE, ""))
        check("Welcome, Ravi." in ravi.locator("h1").inner_text() and email["ravi"] in ravi.locator(".hint").inner_text())

    @case("C02", "Onboarding", "Member", "Mismatched passwords refused on invite", "Enter two different passwords", "Error shown, link still usable")
    def _():
        accept(ravi, links["ravi"], pw["ravi"], pw["ravi"] + "x")
        notice(ravi, "The two passwords do not match.", ".bad")

    @case("C03", "Onboarding", "Member", "Member sets a password and is signed in", "Enter a valid password twice", "Lands on Tasks as Ravi; no Team link")
    def _():
        accept(ravi, links["ravi"], pw["ravi"])
        ravi.wait_for_url(BASE + "/")
        check("Ravi, nothing is open" in ravi.locator("h1").inner_text())
        check(ravi.locator(".nav a", has_text="Team").count() == 0 and ravi.locator(".nav a", has_text="Messages").count() == 1)

    @case("C04", "Onboarding", "Visitor", "Sign-in link works once", "Open Ravi's link again", "Link no longer works")
    def _():
        go(guest, links["ravi"].replace(BASE, ""))
        check("This link no longer works." in guest.locator("h1").inner_text())

    @case("C05", "Onboarding", "Visitor", "Made-up link is rejected", "Open /invite/ with a random code", "Link no longer works")
    def _():
        go(guest, "/invite/" + secrets.token_urlsafe(24))
        check("This link no longer works." in guest.locator("h1").inner_text())

    @case("C06", "Onboarding", "Member", "Expired link is rejected, new link works", "Age Lokesh's link past 7 days, open it, then have the admin create a new one", "Old link refused; new link signs Lokesh in")
    def _():
        data = state()
        next(u for u in data["users"] if u["id"] == ids["lokesh"])["inviteExp"] = int(time.time() * 1000) - 1000
        save_state(data)
        go(guest, links["lokesh"].replace(BASE, ""))
        check("This link no longer works." in guest.locator("h1").inner_text())
        go(asha, "/team")
        check("Sign-in link expired" in member_row(asha, "Lokesh Rao").inner_text())
        member_row(asha, "Lokesh Rao").locator("button", has_text="Create new sign-in link").click()
        notice(asha, "New sign-in link ready for Lokesh Rao.")
        accept(lokesh, member_row(asha, "Lokesh Rao").locator(".invite input").input_value(), pw["lokesh"])
        lokesh.wait_for_url(BASE + "/")

    @case("C07", "Onboarding", "Member", "Remaining people join", "Tara and Meera use their links", "Both signed in; Meera sees Team, Tara does not")
    def _():
        accept(tara, links["tara"], pw["tara"])
        tara.wait_for_url(BASE + "/")
        accept(meera, links["meera"], pw["meera"])
        meera.wait_for_url(BASE + "/")
        meera.locator(".nav .navteam").click()
        tara.locator(".nav .navteam").click()
        check(meera.locator("#teamlist .manage").count() == 1 and tara.locator("#teamlist .manage").count() == 0 and tara.locator("#teamlist a").count() == 5)
        go(asha, "/team")
        check("5 people on the team." in asha.locator("h1").inner_text() and asha.locator(".chip.good", has_text="Active").count() == 5)

    @case("C08", "Team", "Member", "Member cannot open or use Team", "As Ravi open /team, then send an add-person request directly", "Redirected to Tasks; nobody is added")
    def _():
        go(ravi, "/team")
        check(ravi.url == BASE + "/", ravi.url)
        before = len(state()["users"])
        forge(asha, "/team", "Add person", ravi, {"name": "Sneaky Person", "email": "sneaky@example.test", "role": "admin", "phone": ""})
        forge(asha, "/team", 'value="deactivate"', ravi, {"id": ids["tara"]})
        after = state()["users"]
        check(len(after) == before and next(u for u in after if u["id"] == ids["tara"])["active"])

    # ---------------------------------------------------------------- D. Tasks
    @case("D01", "Tasks", "Admin", "Empty state", "Open Tasks with no tasks", "Message invites assigning the first task; all counts are 0")
    def _():
        go(asha)
        check("No tasks yet. Assign the first one above." in asha.locator(".empty").inner_text())
        check([a.inner_text().split()[-1] for a in asha.locator("nav.seg:not(.layout) a").all()] == ["0"] * 6)

    @case("D02", "Tasks", "Admin", "Title is required", "Open Assign a task and leave the title empty", "Form does not submit")
    def _():
        go(asha)
        asha.locator("summary", has_text="Assign a task").click()
        check(not asha.locator("form [name=title]").first.evaluate("el => el.checkValidity()"))

    @case("D02b", "Tasks", "Admin", "Clients are added once, then picked from a list", "Add Moon Beverages, Haldiram, internal, BRPL and parallel with + New client; open Assign a task", "The Client field is a dropdown of those clients plus Celebrations and No client; there is no free-text box")
    def _():
        for name in ["Moon Beverages", "Haldiram", "internal", "BRPL", "parallel"]:
            go(asha)
            asha.locator("summary", has_text="+ New client").click()
            asha.fill(".newclient [name=name]", name)
            asha.locator(".newclient button", has_text="Add client").click()
            notice(asha, f"{name} added")
        go(asha)
        asha.locator("summary", has_text="Assign a task").click()
        field = asha.locator("form").filter(has=asha.locator("button", has_text="Assign task")).locator("[name=project]")
        check(field.evaluate("el => el.tagName") == "SELECT", field.evaluate("el => el.tagName"))
        options = field.locator("option").all_inner_texts()
        # A client must be chosen for a new task; a new one can be named right in the form.
        check(options == ["Choose a client", "BRPL", "Celebrations", "Haldiram", "internal", "Moon Beverages", "parallel", "+ New client…"], options)
        check(asha.locator('input[name=project], datalist#projects').count() == 0)

    @case("D02c", "Tasks", "Member", "A client name that does not exist is refused", "Ravi sends the assign form with a made-up client 'Hladiram' (a typo)", "The typo is refused and makes no client")
    def _():
        before = len(state()["folders"])
        out = forge(asha, "/", "Assign task", ravi, {"title": "Typo client check", "details": "", "assigneeId": ids["ravi"], "priority": "normal", "due": "", "project": "Hladiram", "repeat": "", "steps": ""})
        check("is not a client yet" in out and not any(t["title"] == "Typo client check" for t in state()["tasks"]), out[:200])
        check(len(state()["folders"]) == before and not any(t["project"] == "Hladiram" for t in state()["tasks"]))

    @case("D03", "Tasks", "Admin", "Assign a task to a member", "Assign 'Share bills for Dasna Unit 2' to Ravi: high priority, due tomorrow, project Moon Beverages, two-line details", "Task listed with Due tomorrow, High priority and project chips; form closes")
    def _():
        assign(asha, "Share bills for Dasna Unit 2", "Ravi Kumar", "high", day(1), "Moon Beverages", "April to September.\nUpload to the shared folder.")
        text = row(asha, "Share bills for Dasna Unit 2").inner_text()
        check(all(s in text for s in ["Due tomorrow", "High priority", "Moon Beverages", "For Ravi Kumar, assigned by you", "Upload to the shared folder."]), text)
        check(asha.locator("form").filter(has=asha.locator("button", has_text="Assign task")).is_hidden())

    @case("D04", "Tasks", "Member", "Assignee sees the task as theirs", "Ravi opens Tasks", "Headline counts 1 open task; row reads 'For you, assigned by Asha Verma'")
    def _():
        go(ravi)
        check("Ravi, you have 1 open task." in ravi.locator("h1").inner_text())
        check("For you, assigned by Asha Verma" in row(ravi, "Share bills for Dasna Unit 2").inner_text())

    @case("D05", "Tasks", "Member", "Member assigns an overdue task to the admin", "Ravi assigns 'Sign HSFPL agreement draft' to Asha, due yesterday, project Haldiram", "Asha's headline shows 1 overdue; chip reads Overdue by 1 day")
    def _():
        assign(ravi, "Sign HSFPL agreement draft", "Asha Verma", "normal", day(-1), "Haldiram")
        go(asha)
        check("you have 1 open task, 1 overdue." in asha.locator("h1").inner_text(), asha.locator("h1").inner_text())
        check(row(asha, "Sign HSFPL agreement draft").locator(".chip.bad", has_text="Overdue by 1 day").count() == 1)

    @case("D06", "Tasks", "Member", "Assign to self, low priority, no due date", "Tara assigns 'Update tender tracker' to herself, low priority, project internal", "Chips read No due date and Low priority; 'For you, assigned by you'")
    def _():
        assign(tara, "Update tender tracker", "Tara Singh", "low", "", "internal")
        text = row(tara, "Update tender tracker").inner_text()
        check(all(s in text for s in ["No due date", "Low priority", "For you, assigned by you"]), text)

    @case("D07", "Tasks", "Admin", "Due today is flagged as soon", "Asha assigns 'Call BRPL nodal officer' to Tara, due today, project BRPL", "Amber chip reads Due today")
    def _():
        assign(asha, "Call BRPL nodal officer", "Tara Singh", "normal", day(0), "BRPL")
        check(row(asha, "Call BRPL nodal officer").locator(".chip.warn", has_text="Due today").count() == 1)

    @case("D08", "Tasks", "Admin", "Own and overdue tasks come first", "Asha opens All open", "Her overdue task is first in the list")
    def _():
        go(asha)
        check(asha.locator("li.task h2").first.inner_text() == "Sign HSFPL agreement draft", asha.locator("li.task h2").all_text_contents())

    @case("D09", "Tasks", "Admin", "Tab counts and views", "Read the six tab counts, then open Mine and Assigned by me", "Counts are 4, 1, 2, 0, 1, 0; each view lists only matching tasks")
    def _():
        go(asha)
        counts = [a.inner_text().split()[-1] for a in asha.locator("nav.seg:not(.layout) a").all()]
        check(counts == ["4", "1", "2", "0", "1", "0"], f"counts {counts!r}")
        asha.locator("nav.seg:not(.layout) a", has_text="Mine").click()
        asha.wait_for_url(re.compile(r"view=mine"))
        asha.wait_for_function("document.querySelectorAll('li.task').length === 1")
        check(asha.locator("li.task h2").all_text_contents() == ["Sign HSFPL agreement draft"], asha.locator("li.task h2").all_text_contents())
        asha.locator("nav.seg:not(.layout) a", has_text="Assigned by me").click()
        asha.wait_for_url(re.compile(r"view=given"))
        asha.wait_for_function("document.querySelectorAll('li.task').length === 2")
        got = sorted(asha.locator("li.task h2").all_text_contents())
        check(got == ["Call BRPL nodal officer", "Share bills for Dasna Unit 2"], f"given {got!r}")

    @case("D10", "Tasks", "Admin", "Project filter applies at once", "Choose project Haldiram, then Clear", "List narrows without a button; Clear restores all four")
    def _():
        go(asha)
        asha.locator("form.filters select").nth(0).select_option("Haldiram")
        asha.wait_for_url(re.compile(r"project=Haldiram"))
        asha.locator("li.task h2", has_text="Sign HSFPL").wait_for()
        check(asha.locator("li.task").count() == 1)
        asha.locator("form.filters button", has_text="Clear").click()
        asha.wait_for_url(BASE + "/")
        asha.locator("li.task").nth(3).wait_for()

    @case("D11", "Tasks", "Admin", "Person filter", "Choose person Tara Singh", "Only Tara's two tasks are listed")
    def _():
        go(asha)
        asha.locator("form.filters select").nth(1).select_option(label="Tara Singh")
        asha.wait_for_url(re.compile(r"person="))
        asha.wait_for_function("document.querySelectorAll('li.task').length === 2")
        check(sorted(asha.locator("li.task h2").all_text_contents()) == ["Call BRPL nodal officer", "Update tender tracker"])

    @case("D12", "Tasks", "Member", "Search by title, details and project", "Search 'dasna', then 'shared folder', then 'brpl', then a word that matches nothing", "Each finds the right task; no match shows an empty message")
    def _():
        for term, title in [("dasna", "Share bills for Dasna Unit 2"), ("shared folder", "Share bills for Dasna Unit 2"), ("brpl", "Call BRPL nodal officer")]:
            go(ravi)
            ravi.fill("form.filters input[type=search]", term)
            ravi.keyboard.press("Enter")
            ravi.wait_for_url(re.compile(r"q="))
            ravi.wait_for_function("document.querySelectorAll('li.task').length === 1")
            check(ravi.locator("li.task h2").inner_text() == title, term)
        go(ravi, "/?q=zzzz-no-such-task")
        check("Nothing here with these filters." in ravi.locator(".empty").inner_text())

    @case("D13", "Tasks", "Admin", "Task views cover every client", "Inside the BRPL folder, click Overdue and then All open in the left menu", "Each view shows all clients, matching its count; no view is marked inside a folder")
    def _():
        go(asha, "/?project=BRPL")
        check(asha.locator("nav.seg.views a[aria-current=page]").count() == 0)
        asha.locator("nav.seg.views a", has_text="Overdue").click()
        asha.wait_for_url(re.compile(r"/\?view=late$"))
        asha.locator("nav.seg.views a", has_text="All open").click()
        asha.wait_for_url(re.compile(r"/$"))
        n = int(asha.locator("nav.seg.views a", has_text="All open").locator("span").inner_text())
        check("All open" in asha.locator("nav.seg.views a[aria-current=page]").inner_text() and n > 1)

    @case("D14", "Tasks", "Admin", "Tiles are shortcuts", "Click the Overdue tile, then the Closed tile", "Each opens its view")
    def _():
        go(asha)
        n = asha.locator("a.stat", has_text="Overdue, whole team").locator("strong").inner_text()
        check(n == "1", f"tile {n!r}")
        asha.locator("a.stat", has_text="Overdue, whole team").click()
        asha.wait_for_url(re.compile(r"view=late"))
        asha.wait_for_function("document.querySelectorAll('li.task').length === 1")
        got = asha.locator("li.task h2").all_text_contents()
        check(got == ["Sign HSFPL agreement draft"], f"late {got!r}")
        asha.locator("a.stat", has_text="Closed, last 7 days").click()
        asha.wait_for_url(re.compile(r"view=closed"))

    @case("D15", "Tasks", "Admin", "One action panel at a time", "On one task open Close with update, then Edit", "Opening Edit closes the Close panel")
    def _():
        go(asha)
        r = panel(asha, "Share bills for Dasna Unit 2", "Close with update")
        check(r.locator("textarea[name=update]").is_visible())
        r.locator("summary", has_text="Change details").click()
        check(r.locator("textarea[name=update]").is_hidden() and r.locator("button", has_text="Save changes").is_visible())

    @case("D16", "Tasks", "Member", "Uninvolved member gets no close, edit or delete", "Lokesh looks at a task that is neither his nor assigned by him", "Only Comments and Ask for help are offered")
    def _():
        go(lokesh)
        summaries = row(lokesh, "Share bills for Dasna Unit 2").locator("summary").all_inner_texts()
        check([x.split(" (")[0] for x in summaries] == ["Comments", "Ask for help"], summaries)

    @case("D17", "Tasks", "Member", "Server refuses a close from an uninvolved member", "Lokesh sends the close request for Ravi's task directly", "Refused with a reason; task stays open")
    def _():
        out = forge(ravi, "/", "Close task", lokesh, {"id": task_id("Share bills for Dasna Unit 2"), "update": "Closing someone else's task"})
        check("Only the assignee, the assigner or an admin can close this task." in out)
        check(next(t for t in state()["tasks"] if t["title"] == "Share bills for Dasna Unit 2")["status"] == "open")

    @case("D18", "Tasks", "Member", "Server refuses an edit from the assignee", "Ravi (assignee, not assigner) sends an edit request for his task", "Refused; title unchanged")
    def _():
        out = forge(asha, "/", "Save changes", ravi, {"id": task_id("Share bills for Dasna Unit 2"), "title": "Hijacked title", "assigneeId": ids["ravi"], "priority": "low", "due": "", "project": "", "details": ""})
        check("Only the person who assigned this task can change it." in out)
        check(not any(t["title"] == "Hijacked title" for t in state()["tasks"]))
        check(row(ravi.goto(BASE + "/") and ravi, "Share bills for Dasna Unit 2").locator("summary", has_text="Change details").count() == 0)

    @case("D19", "Tasks", "Admin", "Assigner edits and reassigns", "Asha edits the BRPL task: new title, reassign to Lokesh, high priority, due in 5 days", "Row shows the new values and 'For Lokesh Rao'")
    def _():
        go(asha)
        r = panel(asha, "Call BRPL nodal officer", "Change details")
        r.locator("form [name=title]").fill("Call BRPL nodal officer about NIT 1372")
        choose(r.locator("form [name=assigneeId]"), "Lokesh Rao")
        r.locator("form [name=priority]").select_option("high")
        r.locator("form [name=due]").fill(day(5))
        r.locator("button", has_text="Save changes").click()
        notice(asha, "Task updated.")
        text = row(asha, "Call BRPL nodal officer about NIT 1372").inner_text()
        check("For Lokesh Rao" in text and "High priority" in text and "Due " in text, text)

    @case("D20", "Tasks", "Admin", "Any admin can edit any task", "Meera (admin, not involved) edits Tara's task title", "Saved")
    def _():
        go(meera)
        r = panel(meera, "Update tender tracker", "Change details")
        r.locator("form [name=title]").fill("Update tender tracker for December")
        r.locator("button", has_text="Save changes").click()
        notice(meera, "Task updated.")

    @case("D21", "Tasks", "Member", "Closing needs a real update", "Ravi tries to close with only spaces", "Refused with a message; task stays open")
    def _():
        go(ravi)
        r = panel(ravi, "Share bills for Dasna Unit 2", "Close with update")
        check(not r.locator("textarea[name=update]").evaluate("el => el.checkValidity()"))
        r.locator("textarea[name=update]").fill("    ")
        r.locator("button", has_text="Close task").click()
        notice(ravi, "Write a short update before closing the task.", ".bad")

    @case("D22", "Tasks", "Member", "Assignee closes with an update", "Ravi closes his task with a two-line update", "Confirmation shown; task leaves All open; Closed view shows the update and who closed it")
    def _():
        go(ravi)
        r = panel(ravi, "Share bills for Dasna Unit 2", "Close with update")
        r.locator("textarea[name=update]").fill("Bills for Apr to Sep uploaded.\nTwo months are scanned copies.")
        r.locator("button", has_text="Close task").click()
        notice(ravi, "Task closed with your update.")
        check(row(ravi, "Share bills for Dasna Unit 2").count() == 0 and "nothing is open on your plate" in ravi.locator("h1").inner_text())
        go(asha, "/?view=closed")
        text = row(asha, "Share bills for Dasna Unit 2").inner_text()
        check("Two months are scanned copies." in text and "Closing update from Ravi Kumar" in text and "Closed " in text, text)

    @case("D23", "Tasks", "Admin", "Closed count tile", "Read 'Closed, last 7 days' after D22", "Shows 1")
    def _():
        go(asha)
        check(asha.locator("a.stat", has_text="Closed, last 7 days").locator("strong").inner_text() == "1")

    @case("D24", "Tasks", "Admin", "Assigner closes someone else's task", "Asha closes the BRPL task she assigned to Lokesh", "Closed; update credited to Asha")
    def _():
        go(asha)
        r = panel(asha, "Call BRPL nodal officer about NIT 1372", "Close with update")
        r.locator("textarea[name=update]").fill("Spoke to the nodal officer, EOI date confirmed.")
        r.locator("button", has_text="Close task").click()
        notice(asha, "Task closed with your update.")
        go(lokesh, "/?view=closed")
        check("Closing update from Asha Verma" in row(lokesh, "Call BRPL nodal officer about NIT 1372").inner_text())

    @case("D25", "Tasks", "Admin", "Reopen keeps the earlier update", "Asha reopens Ravi's closed task from the Closed view", "Stays on Closed view with a confirmation; task is open again with 'Earlier update'")
    def _():
        go(asha, "/?view=closed")
        row(asha, "Share bills for Dasna Unit 2").locator("button", has_text="Reopen").click()
        notice(asha, "Task reopened.")
        check("view=closed" in asha.url)
        go(ravi)
        check("Earlier update from you" in row(ravi, "Share bills for Dasna Unit 2").inner_text())

    @case("D26", "Tasks", "Member", "Closing twice is refused", "Ravi closes his task; a second close request for the same task is sent", "Second request says it is already closed")
    def _():
        tid = task_id("Share bills for Dasna Unit 2")
        closing_form = raw(ravi, "/")
        go(ravi)
        r = panel(ravi, "Share bills for Dasna Unit 2", "Close with update")
        r.locator("textarea[name=update]").fill("Scanned months replaced with originals.")
        r.locator("button", has_text="Close task").click()
        notice(ravi, "Task closed with your update.")
        form = next(f for f in re.findall(r"<form[^>]*>.*?</form>", closing_form, flags=re.S) if "Close task" in f)
        data = {m[0]: htmllib.unescape(m[1]) for m in re.findall(r'<input type="hidden" name="([^"]*)"(?: value="([^"]*)")?', form)}
        data.update({"id": tid, "update": "Second close"})
        out = htmllib.unescape(ravi.context.request.post(BASE + "/", multipart=data).text())
        check("That task is already closed." in out)

    @case("D27", "Tasks", "Member", "Members have no Delete", "Ravi and Tara look at every task; Ravi sends a delete request directly", "No Delete button; request refused; task remains")
    def _():
        for page in (ravi, tara):
            go(page)
            check(page.locator("summary", has_text="Delete").count() == 0)
        before = len(state()["tasks"])
        out = forge(asha, "/", "Delete task", ravi, {"id": task_id("Sign HSFPL agreement draft")})
        check("Only an admin can delete a task." in out and len(state()["tasks"]) == before)

    @case("D28", "Tasks", "Admin", "Delete asks before deleting", "Asha clicks Delete on a task", "A warning and a separate Delete task button appear; nothing is deleted yet")
    def _():
        assign(asha, "Temporary task to delete", "Meera Nair")
        r = panel(asha, "Temporary task to delete", "Delete")
        check("cannot be brought back" in r.inner_text() and r.locator("button", has_text="Delete task").is_visible())
        check(any(t["title"] == "Temporary task to delete" for t in state()["tasks"]))

    @case("D29", "Tasks", "Admin", "Admin deletes a task", "Asha confirms with Delete task", "Confirmation shown; task gone for everyone and from storage")
    def _():
        row(asha, "Temporary task to delete").locator("button", has_text="Delete task").click()
        notice(asha, "Task deleted.")
        check(row(asha, "Temporary task to delete").count() == 0)
        go(meera)
        check(row(meera, "Temporary task to delete").count() == 0 and not any(t["title"] == "Temporary task to delete" for t in state()["tasks"]))

    @case("D30", "Tasks", "Admin", "Admin deletes a closed task", "Meera deletes the closed BRPL task from the Closed view", "Deleted; stays on Closed view")
    def _():
        go(meera, "/?view=closed")
        r = panel(meera, "Call BRPL nodal officer about NIT 1372", "Delete")
        r.locator("button", has_text="Delete task").click()
        notice(meera, "Task deleted.")
        check("view=closed" in meera.url and row(meera, "Call BRPL nodal officer about NIT 1372").count() == 0)

    @case("D31", "Tasks", "Member", "Link to one task", "Open /?task=<id> for an existing task, then click Show all tasks", "Only that task is shown with a way back; unknown id falls back to the list")
    def _():
        go(tara, "/?task=" + task_id("Sign HSFPL agreement draft"))
        check("Showing one task." in tara.locator(".onetask").inner_text() and tara.locator("li.task").count() == 1)
        tara.locator(".onetask a").click()
        tara.wait_for_url(BASE + "/")
        go(tara, "/?task=000000000000")
        check(tara.locator(".onetask").count() == 0 and tara.locator("nav.seg:not(.layout)").count() == 1)

    @case("D32", "Tasks", "Admin", "Delete from the one-task view returns to the list", "Asha opens a task by link and deletes it", "Lands on the full list with a confirmation")
    def _():
        assign(asha, "One-view delete", "Asha Verma")
        go(asha, "/?task=" + task_id("One-view delete"))
        r = panel(asha, "One-view delete", "Delete")
        r.locator("button", has_text="Delete task").click()
        notice(asha, "Task deleted.")
        check("task=" not in asha.url and asha.locator("nav.seg:not(.layout)").count() == 1, asha.url)

    @case("D33", "Tasks", "Member", "Double click creates one task", "Tara double-clicks Assign task", "Exactly one task is created")
    def _():
        go(tara)
        tara.locator("summary", has_text="Assign a task").click()
        form = tara.locator("form").filter(has=tara.locator("button", has_text="Assign task"))
        form.locator("[name=title]").fill("Double click check")
        choose(form.locator("[name=assigneeId]"), "Tara Singh")
        form.locator("[name=project]").select_option("internal")
        form.locator("button", has_text="Assign task").dblclick()
        notice(tara, "Task assigned.")
        time.sleep(0.5)
        check(sum(1 for t in state()["tasks"] if t["title"] == "Double click check") == 1)

    @case("D34", "Tasks", "Member", "Markup in text is shown as text", "Ravi assigns a task whose title and details contain a script tag and an image with onerror", "Shown literally; no script runs, no pop-up")
    def _():
        assign(ravi, "<script>alert('x')</script> audit", "Ravi Kumar", details='<img src=x onerror="alert(1)"> end')
        go(tara)
        text = row(tara, "<script>alert('x')</script> audit").inner_text()
        check('<img src=x onerror="alert(1)"> end' in text and not dialogs and tara.locator("li.task img").count() == 0, dialogs)

    @case("D35", "Tasks", "Member", "Hindi, symbols and long titles", "Assign a task titled in Hindi with a rupee amount; check the title length limit", "Title round-trips exactly; title box stops at 200 characters")
    def _():
        title = "बिल जाँच ₹3,91,192.06 – हल्दीराम C1 & C3"
        assign(tara, title, "Ravi Kumar", project="Haldiram")
        go(ravi)
        check(row(ravi, title).count() == 1)
        ravi.locator("summary", has_text="Assign a task").click()
        ravi.locator("form [name=title]").first.fill("x" * 260)
        check(len(ravi.locator("form [name=title]").first.input_value()) == 200)

    # ---------------------------------------------------------------- E. Messages, WhatsApp, Gmail
    def ask_form(page, title):
        go(page)
        r = panel(page, title, "Ask for help")
        return r.locator("form").filter(has=page.locator("button", has_text="Open in WhatsApp"))

    @case("E01", "Messages", "Admin", "Ask for help suggests the right person", "Asha (assignee) opens Ask for help on the task Ravi gave her; Ravi opens it on a task he assigned to Asha", "Assignee is offered the assigner; assigner is offered the assignee")
    def _():
        form = ask_form(asha, "Sign HSFPL agreement draft")
        check(form.locator("[name=toId] option:checked").inner_text() == "Ravi Kumar")
        form = ask_form(ravi, "Sign HSFPL agreement draft")
        check(form.locator("[name=toId] option:checked").inner_text() == "Asha Verma")

    @case("E02", "Messages", "Admin", "WhatsApp opens to the saved number with the message written", "Asha writes a question to Ravi and clicks Open in WhatsApp", "WhatsApp link goes to Ravi's number with the question, task name, due date and a link to the task")
    def _():
        form = ask_form(asha, "Sign HSFPL agreement draft")
        form.locator("[name=text]").fill("Is clause 7 on savings share final?")
        form.locator("button", has_text="Open in WhatsApp").click()
        link = unquote(asha.evaluate("window.__opened").pop())
        check(link.startswith("https://wa.me/919876543210?text=Is clause 7 on savings share final?"), link)
        check("Task: Sign HSFPL agreement draft (Overdue by 1 day)" in link and link.endswith("/?task=" + task_id("Sign HSFPL agreement draft")), link)

    @case("E03", "Messages", "Member", "WhatsApp without a saved number", "Ravi asks Asha (no number saved) and clicks Open in WhatsApp", "A note explains WhatsApp will ask for the contact; link has no number")
    def _():
        form = ask_form(ravi, "Sign HSFPL agreement draft")
        check("Asha Verma has no WhatsApp number saved" in form.inner_text())
        form.locator("button", has_text="Open in WhatsApp").click()
        link = unquote(ravi.evaluate("window.__opened").pop())
        check(link.startswith("https://wa.me/?text=Can you help me with this task?"), link)

    @case("E04", "Messages", "Admin", "Gmail opens a draft to the teammate", "Asha clicks Open in Gmail with a question written", "Gmail compose link addressed to Ravi with subject 'Help needed: <task>' and the message")
    def _():
        form = ask_form(asha, "Sign HSFPL agreement draft")
        form.locator("[name=text]").fill("Please confirm the fee percentage.")
        form.locator("button", has_text="Open in Gmail").click()
        link = unquote(asha.evaluate("window.__opened").pop())
        check(link.startswith(f"https://mail.google.com/mail/?view=cm&fs=1&to={email['ravi']}&su=Help needed: Sign HSFPL agreement draft&body=Please confirm the fee percentage."), link)

    @case("E05", "Messages", "Admin", "Send a help request in the app", "Asha sends 'Is clause 7 on savings share final?' to Ravi from the task", "Confirmation shown; panel text is cleared")
    def _():
        form = ask_form(asha, "Sign HSFPL agreement draft")
        form.locator("[name=text]").fill("Is clause 7 on savings share final?")
        form.locator("button", has_text="Send message").click()
        notice(asha, "Message sent.")
        message = state()["messages"][-1]
        check(message["toId"] == ids["ravi"] and message["taskId"] == task_id("Sign HSFPL agreement draft") and message["readAt"] == 0)

    @case("E06", "Messages", "Member", "Recipient is told there is a message", "Ravi opens any page", "Sidebar shows a 1 badge on Messages and the browser tab reads '(1) jouleWise Tasks'")
    def _():
        go(ravi)
        # The tab count is set in the browser (not by the server), so give it a moment after the page loads.
        ravi.wait_for_function("document.title === '(1) jouleWise Tasks'", timeout=4000)
        check(ravi.locator(".nav a[href='/messages'] .badge").inner_text() == "1" and ravi.title() == "(1) jouleWise Tasks", ravi.title())

    @case("E07", "Messages", "Member", "Opening the conversation marks it read", "Ravi opens Messages", "Message shown with its task; badge and tab count clear by themselves")
    def _():
        ravi.locator(".nav a", has_text="Messages").click()
        ravi.wait_for_url(BASE + "/messages")
        ravi.locator(".talk li", has_text="Is clause 7 on savings share final?").wait_for()
        check(ravi.locator(".talk li .chip").inner_text() == "Sign HSFPL agreement draft")
        ravi.wait_for_function("document.querySelectorAll('.nav a[href=\"/messages\"] .badge').length === 0")
        check(ravi.locator("h1").inner_text() == "No unread messages." and ravi.title() == "jouleWise Tasks")
        check(state()["messages"][-1]["readAt"] > 0)

    @case("E08", "Messages", "Member", "Reply from Messages", "Ravi types a reply and sends it", "Reply appears at the bottom of the conversation without a page jump; box is cleared")
    def _():
        ravi.locator(".thread textarea[name=text]").fill("Yes, final. Legal cleared it on Friday.")
        ravi.locator(".thread button", has_text="Send message").click()
        ravi.locator(".talk li.me", has_text="Legal cleared it on Friday.").wait_for()
        check(ravi.locator(".thread textarea[name=text]").input_value() == "" and ravi.locator(".notice").count() == 0)

    @case("E09", "Messages", "Admin", "Sender sees 'seen' and gets the reply", "Asha opens Messages", "Her message is marked seen; Ravi's reply is shown and then marked read")
    def _():
        go(asha, "/messages")
        asha.locator(".talk li", has_text="Legal cleared it on Friday.").wait_for()
        check(", seen" in asha.locator(".talk li.me small").first.inner_text())
        asha.wait_for_function("document.querySelectorAll('.nav a[href=\"/messages\"] .badge').length === 0")

    @case("E10", "Messages", "Member", "Conversations are private", "Tara and Meera (an admin) open Messages", "Neither sees the Asha and Ravi conversation")
    def _():
        for page in (tara, meera):
            go(page, f"/messages?with={ids['ravi']}")
            check("clause 7" not in page.content() and "Legal cleared" not in page.content())

    @case("E11", "Messages", "Member", "Task chip opens the task", "Ravi clicks the task chip on the message", "The one-task view opens")
    def _():
        go(ravi, "/messages")
        ravi.locator(".talk li .chip").first.click()
        ravi.wait_for_url(re.compile(r"/\?task="))
        check(ravi.locator("li.task h2").text_content().strip() == "Sign HSFPL agreement draft")

    @case("E12", "Messages", "Member", "Start a conversation without a task", "Tara opens Messages, picks Lokesh and writes to him", "Message sent; Lokesh sees 1 unread from Tara")
    def _():
        go(tara, "/messages")
        tara.locator(".people a", has_text="Lokesh Rao").click()
        tara.wait_for_url(re.compile(r"with="))
        tara.locator(".thread textarea[name=text]").fill("Can you cover the tender call at 4 pm?")
        tara.locator(".thread button", has_text="Send message").click()
        tara.locator(".talk li.me", has_text="tender call").wait_for()
        go(lokesh)
        check(lokesh.locator(".nav a[href='/messages'] .badge").inner_text() == "1")

    @case("E13", "Messages", "Member", "Unread counts per person", "Asha also writes to Lokesh; Lokesh opens Messages", "Headline says 2 unread; the newest sender is listed first; opening one leaves the other unread")
    def _():
        go(asha, f"/messages?with={ids['lokesh']}")
        asha.locator(".thread textarea[name=text]").fill("Please share the Bihta site photos.")
        asha.locator(".thread button", has_text="Send message").click()
        asha.locator(".talk li.me", has_text="Bihta").wait_for()
        go(lokesh, f"/messages?with={ids['meera']}")
        check(lokesh.locator("h1").inner_text() == "2 unread messages.")
        check(lokesh.locator(".people a b").first.inner_text() == "Asha Verma")
        lokesh.locator(".people a", has_text="Tara Singh").click()
        lokesh.locator(".talk li", has_text="tender call").wait_for()
        lokesh.wait_for_function("document.querySelector('h1').innerText === '1 unread message.'")

    @case("E14", "Messages", "Member", "Server refuses messages to self and empty messages", "Send a message addressed to oneself, and one with only spaces", "Both refused")
    def _():
        out = forge(tara, f"/messages?with={ids['lokesh']}", "Message to Lokesh", tara, {"toId": ids["tara"], "text": "Note to self"})
        check("Choose who the message is for." in out)
        out = forge(tara, f"/messages?with={ids['lokesh']}", "Message to Lokesh", tara, {"text": "   "})
        check("Write your message first." in out)

    @case("E15", "Messages", "Admin", "Deleting a task keeps its messages", "Asha deletes the task that the first message was about; Ravi reopens the conversation", "Message text remains; the task chip is gone")
    def _():
        assign(asha, "Chip check task", "Ravi Kumar")
        form = ask_form(asha, "Chip check task")
        form.locator("[name=text]").fill("Message that outlives its task.")
        form.locator("button", has_text="Send message").click()
        notice(asha, "Message sent.")
        r = panel(asha, "Chip check task", "Delete")
        r.locator("button", has_text="Delete task").click()
        notice(asha, "Task deleted.")
        go(ravi, f"/messages?with={ids['asha']}")
        item = ravi.locator(".talk li", has_text="Message that outlives its task.")
        check(item.count() == 1 and item.locator(".chip").count() == 0)

    @case("E16", "Messages", "Member", "WhatsApp and Gmail buttons inside a conversation", "Ravi clicks WhatsApp and Gmail at the top of his conversation with Tara", "WhatsApp goes to Tara's number; Gmail is addressed to Tara")
    def _():
        go(ravi, f"/messages?with={ids['tara']}")
        ravi.locator(".thread button", has_text="WhatsApp").click()
        ravi.locator(".thread button", has_text="Gmail").click()
        opened = [unquote(u) for u in ravi.evaluate("window.__opened")[-2:]]
        check(opened[0].startswith("https://wa.me/919988776655?text=") and f"to={email['tara']}" in opened[1], opened)

    # ---------------------------------------------------------------- F. Account
    @case("F01", "Account", "Member", "Password change needs the current password", "Ravi enters a wrong current password", "Refused")
    def _():
        go(ravi, "/account")
        ravi.fill("[name=current]", "wrong-current-pass")
        ravi.fill("[name=password]", pw["ravi"] + "2")
        ravi.fill("[name=confirm]", pw["ravi"] + "2")
        ravi.locator("button", has_text="Change password").click()
        notice(ravi, "Your current password is not right.", ".bad")

    @case("F02", "Account", "Member", "Password change signs out other devices", "Ravi is signed in on a second browser; he changes his password on the first", "First browser stays signed in; second is signed out; old password refused, new one works")
    def _():
        second = person()
        sign_in(second, "ravi")
        second.wait_for_url(BASE + "/")
        go(ravi, "/account")
        ravi.fill("[name=current]", pw["ravi"])
        ravi.fill("[name=password]", pw["ravi"] + "2")
        ravi.fill("[name=confirm]", pw["ravi"] + "2")
        ravi.locator("button", has_text="Change password").click()
        notice(ravi, "Password changed.")
        go(second)
        check(second.url.endswith("/login"), second.url)
        sign_in(second, "ravi")
        notice(second, "Email or password is incorrect.", ".bad")
        pw["ravi"] += "2"
        sign_in(second, "ravi")
        second.wait_for_url(BASE + "/")
        second.context.close()

    @case("F03", "Account", "Admin", "Save, reject and remove own WhatsApp number", "Asha saves a 10-digit number, tries a bad one, then clears it", "Saved with +91; bad one refused; cleared one removed")
    def _():
        def save(value):
            go(asha, "/account")
            asha.fill("[name=phone]", value)
            asha.locator("button", has_text="Save number").click()
        save("90000 12345")
        notice(asha, "WhatsApp number saved.")
        check(asha.locator("[name=phone]").input_value() == "+919000012345")
        save("+91 12")
        notice(asha, "country code", ".bad")
        save("")
        notice(asha, "WhatsApp number saved.")
        check(next(u for u in state()["users"] if u["id"] == ids["asha"]).get("phone") == "")

    @case("F04", "Account", "Member", "One look for everyone", "Tara opens Tasks, Messages and Account; an old look cookie is set to Night", "Every page shows the Lively look with no look switch; Account has no Look section")
    def _():
        tara.context.add_cookies([{"name": "jw_theme", "value": "night", "url": BASE}])
        for path in ["/", "/messages", "/account"]:
            go(tara, path)
            check(tara.evaluate("document.documentElement.dataset.theme") == "glass", path)
            check(tara.locator("[aria-label=Look]").count() == 0, f"look switch on {path}")
        check(tara.locator("h2", has_text="Look").count() == 0)
        go(tara)
        check(tara.locator(".parade").is_visible(), "the banner crew shows")

    @case("F05", "Account", "Visitor", "Sign-in page in the same look", "Open the sign-in page signed out", "Lively look, no look switch")
    def _():
        go(guest, "/login")
        check(guest.evaluate("document.documentElement.dataset.theme") == "glass" and guest.locator("[aria-label=Look]").count() == 0)

    # ---------------------------------------------------------------- G. Phone layout
    @case("G01", "Phone", "Member", "Pages fit a phone screen", "Open Tasks, Messages and Account at 390 px wide in both looks", "No sideways scrolling; navigation is visible")
    def _():
        cookies = [c for c in ravi.context.cookies() if c["name"] == "jw_session"]
        for theme in ("pop",):
            phone = person(viewport={"width": 390, "height": 800}, user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1")
            phone.context.add_cookies(cookies + [{"name": "jw_theme", "value": theme, "url": BASE}])
            for path in ["/", "/messages", f"/messages?with={ids['asha']}", "/account", "/?view=closed"]:
                go(phone, path)
                check(no_overflow(phone), f"{theme} {path} scrolls sideways")
                check(phone.locator(".nav a", has_text="Messages").is_visible())
            memo["phone"] = phone


    @case("G02", "Phone", "Member", "Gmail button uses the phone's mail app", "On a phone, open Ask for help and tap Open in Gmail", "A mailto link is used, addressed to the teammate")
    def _():
        phone = memo["phone"]
        go(phone)
        r = panel(phone, "Sign HSFPL agreement draft", "Ask for help")
        r.locator("button", has_text="Open in Gmail").click()
        link = unquote(phone.evaluate("window.__opened").pop())
        check(link.startswith(f"mailto:{email['asha']}?subject=Help needed: Sign HSFPL agreement draft"), link)

    @case("G03", "Phone", "Member", "Close a task on a phone", "On a phone, Ravi closes the Hindi-titled task with an update", "Closed with confirmation")
    def _():
        phone = memo["phone"]
        go(phone)
        title = "बिल जाँच ₹3,91,192.06 – हल्दीराम C1 & C3"
        r = panel(phone, title, "Close with update")
        r.locator("textarea[name=update]").fill("जाँच पूरी, कोई अंतर नहीं।")
        r.locator("button", has_text="Close task").click()
        notice(phone, "Task closed with your update.")
        check(no_overflow(phone))
        phone.context.close()

    # ---------------------------------------------------------------- H. Deactivation
    @case("H01", "Deactivation", "Admin", "Deactivate a member", "Meera deactivates Lokesh", "Row shows Deactivated; team count drops to 4")
    def _():
        go(meera, "/team")
        member_row(meera, "Lokesh Rao").locator("summary", has_text="Deactivate").click()
        member_row(meera, "Lokesh Rao").locator("button", has_text="Deactivate").click()
        notice(meera, "Saved.")
        check("Deactivated" in member_row(meera, "Lokesh Rao").inner_text() and "4 people on the team." in meera.locator("h1").inner_text())

    @case("H02", "Deactivation", "Member", "Deactivated person is signed out and locked out", "Lokesh clicks around, then tries to sign in", "Sent to sign in; correct password refused")
    def _():
        go(lokesh)
        check(lokesh.url.endswith("/login"), lokesh.url)
        sign_in(lokesh, "lokesh")
        notice(lokesh, "Email or password is incorrect.", ".bad")

    @case("H03", "Deactivation", "Admin", "Deactivated person cannot be given new work or messages", "Open the assign form and Messages; send a message to Lokesh directly", "Not offered in the assign list; conversation says he cannot receive messages; direct request refused")
    def _():
        assign(asha, "Site photos for Bihta", "Meera Nair")
        go(asha)
        asha.locator("summary", has_text="Assign a task").click()
        options = asha.locator("form [name=assigneeId]").first.locator("option").all_inner_texts()
        check("Lokesh Rao" not in options, options)
        go(asha, f"/messages?with={ids['lokesh']}")
        check("is deactivated and cannot receive messages" in asha.locator(".thread").inner_text())
        out = forge(asha, f"/messages?with={ids['meera']}", "Message to Meera", asha, {"toId": ids["lokesh"], "text": "Are you there?"})
        check("Choose who the message is for." in out)

    @case("H04", "Deactivation", "Admin", "Editing a task whose assignee was deactivated", "Give Lokesh a task (by editing storage as if assigned earlier), then Asha edits only its title", "Assignee shown as 'Lokesh Rao (deactivated)' and kept after saving")
    def _():
        data = state()
        task = next(t for t in data["tasks"] if t["title"] == "Site photos for Bihta")
        task["assigneeId"] = ids["lokesh"]
        save_state(data)
        go(asha)
        r = panel(asha, "Site photos for Bihta", "Change details")
        check(r.locator("form [name=assigneeId] option:checked").inner_text() == "Lokesh Rao (deactivated)")
        r.locator("form [name=title]").fill("Site photos for Bihta GSS")
        r.locator("button", has_text="Save changes").click()
        notice(asha, "Task updated.")
        check(next(t for t in state()["tasks"] if t["title"] == "Site photos for Bihta GSS")["assigneeId"] == ids["lokesh"])

    @case("H05", "Deactivation", "Admin", "Reactivate", "Meera reactivates Lokesh; he signs in", "Signed in; sees his task and his unread message")
    def _():
        go(meera, "/team")
        member_row(meera, "Lokesh Rao").locator("button", has_text="Reactivate").click()
        notice(meera, "Saved.")
        sign_in(lokesh, "lokesh")
        lokesh.wait_for_url(BASE + "/")
        check("Lokesh, you have 1 open task." in lokesh.locator("h1").inner_text() and lokesh.locator(".nav a[href='/messages'] .badge").inner_text() == "1")

    # ---------------------------------------------------------------- I. Many saves, many tasks, lockout
    @case("I01", "Reliability", "Team", "Two people save at the same moment", "Asha and Tara each assign 12 tasks, all 24 requests sent at once", "All 24 tasks are saved; none lost")
    def _():
        before = len(state()["tasks"])
        header = lambda page: "; ".join(f"{c['name']}={c['value']}" for c in page.context.cookies())
        out = subprocess.run(["node", os.path.dirname(__file__) + "/parallel.mjs", BASE, header(asha), header(tara), ids["meera"], "12"], capture_output=True, text=True, timeout=120)
        check(out.returncode == 0, out.stderr[-300:])
        titles = [t["title"] for t in state()["tasks"] if t["project"] == "parallel"]
        check(len(state()["tasks"]) == before + 24 and len(set(titles)) == 24, f"{len(titles)} saved, {out.stdout.strip()}")

    @case("I02", "Reliability", "Admin", "Project filter lists every project once", "Open the project list after all the above", "Projects are unique and sorted")
    def _():
        go(asha)
        options = asha.locator("form.filters select").nth(0).locator("option").all_inner_texts()[1:]
        check(options == sorted(set(options)) and "parallel" in options, options)

    @case("I03", "Reliability", "Admin", "Long lists come 60 at a time", "With 230 closed tasks in storage, open Closed, then Show more", "60 shown with a Show more button that adds 60; search still finds an older one")
    def _():
        data = state()
        now = int(time.time() * 1000)
        for i in range(230):
            data["tasks"].append({"id": f"bulk{i:08d}", "title": f"Archived task {i:03d}", "details": "", "assigneeId": ids["meera"], "createdById": ids["asha"], "priority": "normal", "project": "archive", "due": "", "status": "closed", "createdAt": now - 9_000_000 - i, "closedAt": now - 8_000_000 - i * 1000, "closedById": ids["meera"], "update": "Done."})
        save_state(data)
        started = time.time()
        go(asha, "/?view=closed")
        memo["closed_ms"] = int((time.time() - started) * 1000)
        check(asha.locator("li.task").count() == 60)
        check(re.search(r"Showing 60 of 23\d\.", asha.locator("main > p.more").inner_text()) is not None)
        asha.locator("p.more a", has_text="Show 60 more").click(); asha.wait_for_url(re.compile("show=120"))
        asha.wait_for_load_state("networkidle")
        check(asha.locator("li.task").count() == 120)
        go(asha, "/?view=closed&q=Archived+task+229")
        check(asha.locator("li.task h2").all_text_contents() == ["Archived task 229"])

    @case("I04", "Reliability", "Visitor", "Health check", "Open /api/health", "Answers ok")
    def _():
        check(json.loads(raw(guest, "/api/health"))["ok"] is True)

    @case("I05", "Setup and sign-in", "Member", "Lock after repeated wrong passwords", "Enter a wrong password for Tara's account 8 times, then the right one", "Ninth attempt says too many attempts, even with the right password; other accounts are unaffected")
    def _():
        attacker = person()
        for _ in range(8):
            sign_in(attacker, "tara", "wrong-" + secrets.token_urlsafe(6))
            notice(attacker, "Email or password is incorrect.", ".bad")
        sign_in(attacker, "tara")
        notice(attacker, "Too many wrong attempts. Try again in 15 minutes.", ".bad")
        sign_in(attacker, "meera")
        attacker.wait_for_url(BASE + "/")
        go(tara)
        check(tara.url == BASE + "/", "Tara's existing session should keep working")

    browser.close()

fails = [r for r in results if r["result"] == "Fail"]
with open(OUT, "w") as f:
    json.dump({"results": results, "closedListMs": memo.get("closed_ms"), "dialogs": dialogs}, f, ensure_ascii=False, indent=1)
print(f"\n{len(results)} cases, {len(results) - len(fails)} passed, {len(fails)} failed")
