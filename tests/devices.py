# Round 2: every page on phone, tablet and desktop; axe accessibility scan; keyboard-only use; reduced motion;
# scroll smoothness with 120 tasks. Runs on a local copy seeded by seed.mjs (COUNT=120).
import json, os, re, statistics
from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
who = json.load(open("/tmp/seed.json"))
AXE = open("/home/claude/tests/vendor/node_modules/axe-core/axe.min.js").read()
fails, count, report = [], [0], []

def check(cid, ok, why=""):
    count[0] += 1
    print(("PASS  " if ok else "FAIL  ") + cid + ("" if ok else f"  <- {why}"), flush=True)
    if not ok: fails.append(cid)

SIZES = {"phone": (390, 844), "tablet": (820, 1180), "desktop": (1280, 900)}
PAGES = ["/", "/?layout=list", "/?view=closed", "/activity", "/messages", "/team", "/account"]

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])

    def signed_in(size, **extra):
        ctx = browser.new_context(viewport={"width": size[0], "height": size[1]}, has_touch=size[0] < 1000, **extra)
        page = ctx.new_page()
        page.goto(BASE + "/login"); page.fill("[name=email]", who["email"]); page.fill("[name=password]", who["password"])
        page.click("button:has-text('Sign in')"); page.wait_for_url(BASE + "/")
        return page

    # an OAuth consent address for a registered Claude client
    reg = browser.new_context().request.post(BASE + "/oauth/register", data={"redirect_uris": ["https://claude.ai/api/mcp/auth_callback"], "client_name": "Claude"})
    consent = "/oauth/authorize?" + "&".join([f"client_id={reg.json()['client_id']}", "redirect_uri=https%3A%2F%2Fclaude.ai%2Fapi%2Fmcp%2Fauth_callback",
                                              "response_type=code", "state=s", "code_challenge=" + "a" * 43, "code_challenge_method=S256"])

    # ---------- layouts on three screens
    for name, size in SIZES.items():
        page = signed_in(size)
        wide, small, covered = [], set(), []
        for path in PAGES + [consent]:
            page.goto(BASE + path); page.wait_for_load_state("networkidle")
            if page.evaluate("document.documentElement.scrollWidth") > size[0] + 1: wide.append(path)
            if name != "desktop":
                small |= set(page.evaluate("""() => [...document.querySelectorAll('a, button, summary, input:not([type=hidden]), select, textarea')]
                  .filter(e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e);
                    if (!r.width || !r.height || !e.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true }) || e.closest('[aria-hidden=true], .grid12, .bugmenu, details:not([open]) > :not(summary)')) return false;
                    if (e.tagName === 'A' && e.closest('p, li q, small, .meta, blockquote, .notice') && !e.classList.contains('btn')) return false;
                    if (e.type === 'radio' || e.type === 'checkbox') return r.height < 20;
                    const after = getComputedStyle(e, '::after'); const grow = after.content !== 'none' && after.position === 'absolute' ? -2 * parseFloat(after.top || 0) : 0;
                    return r.height + Math.max(0, grow) < 40; })
                  .map(e => location.pathname + ' ' + (e.className || e.tagName).toString().slice(0, 30) + ' "' + (e.innerText || e.name || '').trim().slice(0, 24) + '" ' + Math.round(e.getBoundingClientRect().height))"""))
            # at the very bottom of the page nothing you can press may sit under the bug bin
            page.evaluate("scrollTo(0, document.documentElement.scrollHeight)"); page.wait_for_timeout(100)
            covered += page.evaluate("""() => { const bin = document.querySelector('.bugbin'); if (!bin) return [];
                const b = bin.getBoundingClientRect();
                return [...document.querySelectorAll('a, button, summary, input, select, textarea')].filter(e => !bin.contains(e) && !e.closest('.taskbug') && e.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true })).filter(e => {
                  const r = e.getBoundingClientRect(); return r.width && r.right > b.left && r.left < b.right && r.bottom > b.top && r.top < b.bottom; })
                  .map(e => location.pathname + ' "' + (e.innerText || e.name || e.className).toString().trim().slice(0, 24) + '"'); }""")
        check(f"D-{name}-1 no page scrolls sideways", not wide, wide)
        if name != "desktop":
            check(f"D-{name}-2 every button and field is at least 40 px tall", not small, sorted(small)[:12])
        check(f"D-{name}-3 the bug bin covers nothing at the end of any page", not covered, covered[:8])
        page.context.close()

    # ---------- axe on every page (desktop and phone)
    for name in ["desktop", "phone"]:
        page = signed_in(SIZES[name])
        found = {}
        for path in PAGES + [consent]:
            page.goto(BASE + path); page.wait_for_load_state("networkidle")
            page.add_script_tag(content=AXE)
            res = page.evaluate("async () => (await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'] })).violations.map(v => [v.id, v.impact, v.nodes.length, v.nodes[0].target.join(' ')])")
            for vid, impact, n, target in res:
                found.setdefault(vid, []).append(f"{path} x{n} {impact} {target}")
        signed_out = browser.new_page(viewport={"width": SIZES[name][0], "height": SIZES[name][1]})
        signed_out.goto(BASE + "/login"); signed_out.add_script_tag(content=AXE)
        for vid, impact, n, target in signed_out.evaluate("async () => (await axe.run()).violations.map(v => [v.id, v.impact, v.nodes.length, v.nodes[0].target.join(' ')])"):
            found.setdefault(vid, []).append(f"/login x{n} {impact} {target}")
        serious = {k: v for k, v in found.items() if any(" serious " in x or " critical " in x for x in v)}
        report.append((name, found))
        check(f"A-{name} no serious or critical accessibility problems", not serious, json.dumps(serious, indent=1)[:2500])
        page.context.close()

    # ---------- keyboard only: assign, comment, close
    page = signed_in(SIZES["desktop"])
    page.goto(BASE + "/?layout=list"); page.wait_for_load_state("networkidle")
    def tab_to(match, limit=400):
        for _ in range(limit):
            page.keyboard.press("Tab")
            info = page.evaluate("""() => { const e = document.activeElement, s = getComputedStyle(e);
                return { text: (e.innerText || e.getAttribute('aria-label') || e.name || '').trim(), ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 || s.boxShadow !== 'none' }; }""")
            if re.search(match, info["text"]): return info
        return None
    rings = []
    f = tab_to(r"^Assign a task"); rings.append(f and f["ring"])
    page.keyboard.press("Enter")
    # opening the form puts the cursor in its title box by itself (no Tab needed); wait for that, then type
    page.wait_for_function("document.activeElement && document.activeElement.name === 'title'", timeout=5000)
    page.keyboard.type("Keyboard-only task")
    f = tab_to(r"^Assign task$", 30); rings.append(f and f["ring"])
    # the For list still needs a person: choose one with the keyboard
    page.focus(".toolbar form [name=assigneeId]"); page.keyboard.press("ArrowDown"); page.keyboard.press("ArrowDown")
    # and a client, now required for a new task: the first one in the list, picked with the keyboard too
    page.focus(".toolbar form [name=project]"); page.keyboard.press("ArrowDown")
    picked = (page.input_value(".toolbar form [name=assigneeId]"), page.input_value(".toolbar form [name=project]"))
    tab_to(r"^Assign task$", 30); page.keyboard.press("Enter")
    try: page.locator(".notice").first.wait_for(timeout=15000)
    except Exception:
        print("K1 debug: picked", picked, "title", page.input_value(".toolbar form [name=title]") if page.locator(".toolbar form [name=title]").count() else None, "url", page.url)
        page.screenshot(path="/tmp/k1.png"); raise
    check("K1 a task can be assigned with the keyboard alone", "Task assigned" in page.locator(".notice").inner_text())
    page.goto(BASE + "/?layout=list&q=Keyboard-only"); page.wait_for_load_state("networkidle")
    task = page.locator("li.task", has=page.locator("h2", has_text="Keyboard-only task")).first
    tid = task.get_attribute("id")
    page.focus(f"#{tid} h2 a")
    f = tab_to(r"^Comments"); rings.append(f and f["ring"]); page.keyboard.press("Enter")
    page.keyboard.press("Tab"); page.keyboard.type("Typed without a mouse")
    f = tab_to(r"^Post comment$", 10); rings.append(f and f["ring"]); page.keyboard.press("Enter")
    page.wait_for_timeout(1200)
    check("K2 a comment can be posted with the keyboard alone", "Comments (1)" in page.locator(f"#{tid}").inner_text() and "Typed without a mouse" in (page.locator(f"#{tid}").text_content() or ""))
    page.focus(f"#{tid} h2 a")
    f = tab_to(r"^Close with update"); rings.append(f and f["ring"]); page.keyboard.press("Enter")
    page.keyboard.press("Tab"); page.keyboard.type("Closed by keyboard")
    f = tab_to(r"^Close task$", 10); rings.append(f and f["ring"]); page.keyboard.press("Enter")
    page.wait_for_timeout(1200)
    check("K3 a task can be closed with the keyboard alone", "Task closed" in page.locator(".notice").inner_text())
    check("K4 every focused control shows a visible focus ring", all(rings), rings)
    page.context.close()

    # ---------- reduced motion
    page = signed_in(SIZES["desktop"], reduced_motion="reduce")
    page.goto(BASE + "/"); page.wait_for_timeout(1500)
    moving = page.evaluate("document.getAnimations().filter(a => a.playState === 'running').length")
    bug = page.locator(".taskbug")
    pos1 = bug.evaluate("e => e.style.transform") if bug.count() else ""
    page.wait_for_timeout(800)
    pos2 = bug.evaluate("e => e.style.transform") if bug.count() else ""
    check("M1 with reduced motion nothing animates", moving == 0, f"{moving} animations running")
    check("M2 with reduced motion the bug sits still", pos1 == pos2, f"{pos1} -> {pos2}")
    check("M3 the task bug game is gone", page.locator(".taskbug, .bugbin").count() == 0, page.locator(".taskbug, .bugbin").count())
    page.context.close()

    # ---------- scroll smoothness, 120+ tasks
    for layout in ["board", "list"]:
        page = signed_in(SIZES["desktop"])
        page.goto(BASE + f"/?layout={layout}"); page.wait_for_load_state("networkidle"); page.wait_for_timeout(800)
        page.evaluate("""() => { window.__f = []; let last = performance.now();
            const tick = (t) => { __f.push(t - last); last = t; if (__f.length < 400) requestAnimationFrame(tick); }; requestAnimationFrame(tick); }""")
        for _ in range(60):
            page.mouse.wheel(0, 240); page.wait_for_timeout(16)
        page.wait_for_timeout(500)
        frames = page.evaluate("__f.slice(5)")
        p95 = sorted(frames)[int(len(frames) * 0.95)]
        long = sum(1 for x in frames if x > 50)
        n = page.locator(".note, li.task").count()
        print(f"   scroll {layout}: {n} tasks on page, median frame {statistics.median(frames):.1f} ms, 95th {p95:.1f} ms, frames over 50 ms: {long}")
        check(f"S-{layout} scrolling stays smooth (95% of frames under 34 ms)", p95 < 34, f"p95 {p95:.1f} ms")
        page.context.close()
    browser.close()

for name, found in report:
    print(f"\naxe findings, {name}:")
    for k, v in sorted(found.items()):
        print(f"  {k}: {len(v)} page(s), e.g. {v[0]}")
print(f"\n{count[0]} checks, {count[0] - len(fails)} passed" + (f", FAILED: {' '.join(fails)}" if fails else ""))
