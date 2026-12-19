# Measures how much work the browser does while scrolling the task list (localhost only).
import json, os, sys
from collections import defaultdict
from playwright.sync_api import sync_playwright

base = os.environ["BASE"]
who = json.load(open("/tmp/seed.json"))
WATCH = ["RasterTask", "Paint", "PrePaint", "Layout", "UpdateLayoutTree", "Layerize", "Commit", "GPUTask", "DrawFrame", "viz::DisplayScheduler::DrawAndSwap", "Display::DrawAndSwap", "Graphics.Pipeline.DrawAndSwap"]
out = {}
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    for theme in os.environ.get("THEMES", "pop sun night day").split():
        for label, size in [(l, z) for l, z in [("desktop", (1280, 900)), ("phone", (390, 844))] if l in os.environ.get("SIZES", "desktop phone")]:
            context = browser.new_context(viewport={"width": size[0], "height": size[1]}, device_scale_factor=2 if label == "phone" else 1)
            context.add_cookies([{"name": "jw_theme", "value": theme, "url": base}])
            page = context.new_page()
            page.goto(base + "/login")
            page.fill("[name=email]", who["email"])
            page.fill("[name=password]", who["password"])
            page.click("button:has-text('Sign in')")
            page.wait_for_url(base + "/")
            page.wait_for_load_state("networkidle")
            if os.environ.get("EXTRA_CSS"): page.add_style_tag(content=os.environ["EXTRA_CSS"]); page.wait_for_timeout(300)
            nodes = page.evaluate("document.querySelectorAll('*').length")
            height = page.evaluate("document.documentElement.scrollHeight")
            page.mouse.move(size[0] // 2, size[1] // 2)
            browser.start_tracing(page=page, categories=["cc", "viz", "gpu", "blink", "devtools.timeline", "disabled-by-default-devtools.timeline", "benchmark"])
            frames = page.evaluate("""async () => {
              const gaps = []; let last = performance.now();
              const total = document.documentElement.scrollHeight - innerHeight;
              for (let y = 0; y < Math.min(total, 9000); y += 60) {
                window.scrollTo(0, y);
                await new Promise(requestAnimationFrame);
                const now = performance.now(); gaps.push(now - last); last = now;
              }
              gaps.sort((a, b) => a - b);
              return { n: gaps.length, mean: gaps.reduce((a, b) => a + b, 0) / gaps.length, p95: gaps[Math.floor(gaps.length * 0.95)], slow: gaps.filter((g) => g > 25).length };
            }""")
            trace = json.loads(browser.stop_tracing())
            events = trace["traceEvents"] if isinstance(trace, dict) else trace
            total = defaultdict(float)
            for e in events:
                if e.get("ph") == "X" and e.get("name") in WATCH:
                    total[e["name"]] += e.get("dur", 0) / 1000
            work = sum(total.values())
            out[f"{theme} {label}"] = {"nodes": nodes, "pageHeight": height, "frames": frames["n"], "meanFrameMs": round(frames["mean"], 1), "p95FrameMs": round(frames["p95"], 1), "slowFrames": frames["slow"], "workMs": round(work), "top": {k: round(v) for k, v in sorted(total.items(), key=lambda kv: -kv[1])[:6]}}
            context.close()
    browser.close()
json.dump(out, open(os.environ.get("OUT", "/tmp/scroll.json"), "w"), indent=1)
for k, v in out.items():
    print(k, json.dumps(v))
