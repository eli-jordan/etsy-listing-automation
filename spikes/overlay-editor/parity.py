"""SPIKE, throwaway: the parity test for the overlay editor. Renders every saved image with overlays
in Node (render-node.mjs) and in Playwright's Chromium (render.html, the editor's own react-konva
components), then fails when the Konva trees differ at all or the pixels differ in solid blocks.

    npm run dev                              (the editor's dev server on :8203, in another shell)
    uv run --with playwright --with numpy --with pillow python parity.py [key ...]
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
URL = "http://localhost:8203/render.html"
TOLERANCE = 3  # per channel
BLOCK = 5  # a real difference (wrap, place, size, colour, missing glyph) covers solid 5x5 blocks;
#            the two Skias' anti-aliasing only differs along 1-2 px edges
BUDGET = 0  # solid-block pixels allowed


def solid(mask: np.ndarray) -> np.ndarray:
    """Pixels whose whole BLOCK x BLOCK neighbourhood differs (a binary erosion)."""
    out = mask.copy()
    r = BLOCK // 2
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            out &= np.roll(np.roll(mask, dy, axis=0), dx, axis=1)
    return out


def first_difference(a, b, where):
    if type(a) is not type(b) or (not isinstance(a, (dict, list)) and a != b):
        return f"{where}: node {a!r} vs chrome {b!r}"
    if isinstance(a, list):
        if len(a) != len(b):
            return f"{where}: node has {len(a)}, chrome {len(b)}"
        return next((d for i, (x, y) in enumerate(zip(a, b)) if (d := first_difference(x, y, f"{where}[{i}]"))), None)
    if isinstance(a, dict):
        for k in sorted(set(a) | set(b)):
            if d := first_difference(a.get(k), b.get(k), f"{where}.{k}"):
                return d
    return None


node = subprocess.run(
    ["node", "render-node.mjs", "out/parity", *sys.argv[1:]], cwd=HERE, check=True, capture_output=True, text=True, shell=sys.platform == "win32"
)
renders = json.loads(node.stdout.strip().splitlines()[-1])["results"]

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page()
    page.on("pageerror", lambda e: print("page error:", e, file=sys.stderr))
    page.set_default_timeout(90_000)
    page.goto(URL)
    page.wait_for_function("window.ready === true")
    for r in renders:
        result = page.evaluate("(k) => window.renderImage(k)", r["key"])
        (OUT / f"{r['name']}.chrome.png").write_bytes(base64.b64decode(result["b64"]))
        (OUT / f"{r['name']}.chrome.json").write_text(json.dumps(result["tree"], indent=1))
    browser.close()

failed = []
for r in renders:
    name = r["name"]
    # Exact: both interpreters built the same Konva tree from the same description.
    drift = first_difference(
        json.loads((OUT / f"{name}.napi.json").read_text()), json.loads((OUT / f"{name}.chrome.json").read_text()), "layer"
    )
    if drift:
        print(f"FAIL {r['key']:62} tree: {drift}")
        failed.append(name)
        continue
    # Pixels: the two Skias drew that tree the same way (fonts, SVGs, TextPath, filters).
    a = np.asarray(Image.open(OUT / f"{name}.napi.png").convert("RGB"), dtype=np.int16)
    b = np.asarray(Image.open(OUT / f"{name}.chrome.png").convert("RGB"), dtype=np.int16)
    d = np.abs(a - b).max(axis=2)
    blocks = solid(d > TOLERANCE)
    Image.fromarray(np.clip(d * 8, 0, 255).astype(np.uint8)).save(OUT / f"{name}.diff.png")
    ok = int(blocks.sum()) <= BUDGET
    edges = float((d > TOLERANCE).mean() * 100)
    print(f"{'ok  ' if ok else 'FAIL'} {r['key']:62} solid {int(blocks.sum()):6} px  edges {edges:5.3f} %  max {int(d.max()):3}  node {r['ms']} ms")
    if not ok:
        failed.append(name)
sys.exit(1 if failed else 0)
