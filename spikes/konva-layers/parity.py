"""SPIKE, throwaway: the parity test. Renders every fixture in Node and in Playwright's Chromium
(the editor's own components) and fails when they differ by more than the budget.

    npm run build && uv run python serve.py 8202   (in another shell)
    uv run python parity.py
"""

import base64
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

HERE = Path(__file__).parent
OUT = HERE / "out/parity"
TOLERANCE = 3  # per channel, as the goldens use
BLOCK = 5  # a real difference (a different wrap, place, size or colour) covers solid 5x5 blocks;
#            the two Skias' anti-aliasing only ever differs along 1-2 px edges
BUDGET = 0  # solid blocks allowed


def solid(mask: np.ndarray) -> np.ndarray:
    """Pixels whose whole BLOCK x BLOCK neighbourhood differs (a binary erosion)."""
    out = mask.copy()
    r = BLOCK // 2
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            out &= np.roll(np.roll(mask, dy, axis=0), dx, axis=1)
    return out

names = json.loads(subprocess.run(["node", "render-node.mjs", "--fixtures", "out/parity"], cwd=HERE, check=True, capture_output=True, text=True).stdout)
with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page()
    page.on("pageerror", lambda e: print("page error:", e, file=sys.stderr))
    page.set_default_timeout(60_000)
    page.goto("http://localhost:8202/render.html")
    page.wait_for_function("window.ready === true")
    for name in names:
        result = page.evaluate("(n) => window.renderScene(window.FIXTURES[n]).then(r => ({b64: r.b64, tree: r.tree}))", name)
        (OUT / f"{name}.chrome.png").write_bytes(base64.b64decode(result["b64"]))
        (OUT / f"{name}.chrome.json").write_text(json.dumps(result["tree"], indent=1))
    browser.close()

def first_difference(a, b, where="layer"):
    if type(a) is not type(b) or (not isinstance(a, (dict, list)) and a != b):
        return f"{where}: node {a!r} vs chrome {b!r}"
    if not isinstance(a, (dict, list)):
        return None
    if isinstance(a, list):
        if len(a) != len(b):
            return f"{where}: node has {len(a)}, chrome {len(b)}"
        return next((d for i, (x, y) in enumerate(zip(a, b)) if (d := first_difference(x, y, f"{where}[{i}]"))), None)
    for k in sorted(set(a) | set(b)):
        if (d := first_difference(a.get(k), b.get(k), f"{where}.{k}")):
            return d
    return None


failed = []
for name in names:
    # Exact check: both interpreters built the same Konva tree (catches drift of any size).
    drift = first_difference(json.loads((OUT / f"{name}.node.json").read_text()), json.loads((OUT / f"{name}.chrome.json").read_text()), name)
    if drift:
        print(f"FAIL {name:24} trees differ at {drift}")
        failed.append(name)
        continue
    # Pixel check: the two Skias drew that tree the same way (catches font-metric and engine drift).
    a = np.asarray(Image.open(OUT / f"{name}.node.png").convert("RGB"), dtype=np.int16)
    b = np.asarray(Image.open(OUT / f"{name}.chrome.png").convert("RGB"), dtype=np.int16)
    d = np.abs(a - b).max(axis=2)
    edges = float((d > TOLERANCE).mean() * 100)
    blocks = solid(d > TOLERANCE)
    Image.fromarray(np.clip(d * 8, 0, 255).astype(np.uint8)).save(OUT / f"{name}.diff.png")
    ok = int(blocks.sum()) <= BUDGET
    print(f"{'ok  ' if ok else 'FAIL'} {name:24} solid {int(blocks.sum()):6} px   edges {edges:5.3f} %   max {int(d.max())}")
    if not ok:
        failed.append(name)
sys.exit(1 if failed else 0)
