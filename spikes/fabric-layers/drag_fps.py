"""SPIKE, throwaway: drag the Polaroid in editor.html with a real mouse and count painted frames."""

import json
import sys

from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch(args=["--enable-gpu-rasterization"])
    page = browser.new_page(viewport={"width": 1440, "height": 960})
    page.goto("http://localhost:8137/editor.html" + (sys.argv[1] if len(sys.argv) > 1 else ""))
    page.wait_for_function("window.editorReady === true")
    box = page.evaluate("""() => {
        const c = window.__canvas, o = c.getObjects().find(x => x.layerId === 'polaroid');
        const r = c.upperCanvasEl.getBoundingClientRect(), k = r.width / 2048;
        return { x: r.left + o.left * k, y: r.top + o.top * k };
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
    frames = sorted(page.evaluate("window.__frames.slice(5)"))
    left = page.evaluate("Math.round(window.__canvas.getObjects().find(x => x.layerId === 'polaroid').left)")
    print(json.dumps({"frames": len(frames), "medianFrameMs": round(frames[len(frames) // 2], 1),
                      "p90FrameMs": round(frames[int(len(frames) * 0.9)], 1), "polaroidLeftAfterDrag": left}))
    browser.close()
