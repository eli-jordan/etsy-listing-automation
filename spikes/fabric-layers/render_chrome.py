"""SPIKE, throwaway: render the scene in Playwright's Chromium (Skia) and time it.

    uv run python spikes/fabric-layers/render_chrome.py [warm-runs] [out.png]

Needs the spike folder served at http://localhost:8137 (python -m http.server 8137).
"""

import base64
import json
import statistics
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).parent
warm = int(sys.argv[1]) if len(sys.argv) > 1 else 5
out = HERE / (sys.argv[2] if len(sys.argv) > 2 else "out/chrome.png")

t0 = time.perf_counter()
with sync_playwright() as p:
    browser = p.chromium.launch()
    t_launch = time.perf_counter()
    page = browser.new_page()
    page.goto("http://localhost:8137/render.html")
    page.wait_for_function("window.ready === true")
    t_page = time.perf_counter()

    def render() -> dict:
        start = time.perf_counter()
        result = page.evaluate("() => window.renderScene()")
        png = base64.b64decode(result.pop("b64"))
        result["png"] = png
        result["roundTrip"] = (time.perf_counter() - start) * 1000
        return result

    first = render()
    out.write_bytes(first["png"])
    runs = [render() for _ in range(warm)]
    browser.close()

med = lambda key: round(statistics.median(r[key] for r in runs)) if runs else None  # noqa: E731
print(
    json.dumps(
        {
            "engine": "Playwright Chromium (Skia)",
            "launchMs": round((t_launch - t0) * 1000),
            "pageReadyMs": round((t_page - t_launch) * 1000),
            "firstMs": round(first["roundTrip"]),
            "warmMedianMs": med("roundTrip"),
            "warmBuildMs": med("build"),
            "warmEncodeMs": med("encode"),
            "warmTransferMs": med("transfer"),
            "pngBytes": len(first["png"]),
        }
    )
)
