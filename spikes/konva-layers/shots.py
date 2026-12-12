"""SPIKE, throwaway: screenshots of the react-konva editor, plus a check that typing on the image works."""

from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    b = p.chromium.launch()
    page = b.new_page(viewport={"width": 1440, "height": 960})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto("http://localhost:8202/index.html")
    page.wait_for_function("window.editorReady === true && !!window.__stage.findOne('#sticker')")
    page.wait_for_timeout(400)
    page.screenshot(path="out/editor.png")
    pos = page.evaluate("""() => { const s = window.__stage, o = s.findOne('#title'), r = s.container().getBoundingClientRect();
        const p = o.getAbsolutePosition(); return { x: r.left + p.x, y: r.top + p.y }; }""")
    page.mouse.dblclick(pos["x"], pos["y"])
    page.wait_for_selector("textarea.textedit")
    page.screenshot(path="out/editor-typing.png")
    page.keyboard.press("Control+A")
    page.keyboard.type("Your dog, hand drawn")
    page.keyboard.press("Enter")
    page.get_by_role("button", name="+ Add").click()
    page.get_by_role("button", name="Sticker").click()
    page.wait_for_timeout(400)
    page.screenshot(path="out/editor-added.png")
    print({"text": page.evaluate("window.__stage.findOne('#title').text()"), "nodes": page.evaluate("window.__stage.getLayers()[0].getChildren().length"), "errors": errors})
    b.close()
