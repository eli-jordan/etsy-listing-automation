"""SPIKE, throwaway: drag the Polaroid in the react-konva editor with a real mouse and count painted frames."""

import json
import sys

from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch(args=["--enable-gpu-rasterization"])
    page = browser.new_page(viewport={"width": 1440, "height": 960})
    page.goto("http://localhost:8202/index.html" + (sys.argv[1] if len(sys.argv) > 1 else ""))
    page.wait_for_function("window.editorReady === true && !!window.__stage.findOne('#polaroid')")
    page.wait_for_timeout(300)
    box = page.evaluate("""() => {
        const s = window.__stage, o = s.findOne('#polaroid');
        const r = s.container().getBoundingClientRect(), p = o.getAbsolutePosition();
        const k = r.width / s.width();
        return { x: r.left + p.x * k, y: r.top + p.y * k };
    }""")
    page.evaluate("""() => { window.__frames = []; let last = performance.now();
        const tick = () => { const now = performance.now(); window.__frames.push(now - last); last = now;
            if (window.__frames.length < 400) requestAnimationFrame(tick); };
        requestAnimationFrame(tick); }""")
    page.mouse.move(box["x"], box["y"])
    page.mouse.down()
    for i in range(120):
        page.mouse.move(box["x"] - i * 3, box["y"] - i * 2)
    page.mouse.up()
    page.wait_for_timeout(100)
    frames = sorted(page.evaluate("window.__frames.slice(5)"))
    left = page.evaluate("Math.round(window.__stage.findOne('#polaroid').x())")
    saved = page.evaluate("document.querySelector('pre').textContent.includes('\"left\": ' + Math.round(window.__stage.findOne('#polaroid').x()))")
    print(json.dumps({"frames": len(frames), "medianFrameMs": round(frames[len(frames) // 2], 1),
                      "p90FrameMs": round(frames[int(len(frames) * 0.9)], 1), "polaroidLeftAfterDrag": left,
                      "modelUpdated": saved}))
    browser.close()
