"""SPIKE, throwaway: compare Konva's three Node backends against Chrome on the saved images and on the
stress scenes (scripts/stress-project.mjs). Same tolerance and solid-block rule as parity.py.

    npm run dev                              (the editor's dev server on :8203, in another shell)
    node scripts/stress-project.mjs
    uv run --with playwright --with numpy --with pillow python backends.py
"""

import base64
import json
import os
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

HERE = Path(__file__).parent
URL = "http://localhost:8203/render.html"
BACKENDS = ["napi", "skia", "canvas"]
TOLERANCE, BLOCK = 3, 5
REPEAT = 5
SETS = {"saved": HERE / "cache/project.json", "stress": HERE / "cache/stress-project.json"}


def solid(mask):
    out, r = mask.copy(), BLOCK // 2
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            out &= np.roll(np.roll(mask, dy, axis=0), dx, axis=1)
    return out


def same_tree(a, b):
    """parity.py's rule: a missing key equals null."""
    if type(a) is not type(b):
        return False
    if isinstance(a, list):
        return len(a) == len(b) and all(same_tree(x, y) for x, y in zip(a, b))
    if isinstance(a, dict):
        return all(same_tree(a.get(k), b.get(k)) for k in set(a) | set(b))
    return a == b


def node(backend, project, out):
    env = {**os.environ, "BACKEND": backend, "PROJECT": str(project), "REPEAT": str(REPEAT)}
    run = subprocess.run(
        ["node", "render-node.mjs", str(out.relative_to(HERE))], cwd=HERE, env=env, capture_output=True, text=True,
        shell=sys.platform == "win32",
    )
    if run.returncode:
        print(f"{backend}: node failed\n{run.stderr[-2000:]}")
        return None
    return json.loads(run.stdout.strip().splitlines()[-1])


rows, runs = [], {}
with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page()
    page.on("pageerror", lambda e: print("page error:", e, file=sys.stderr))
    page.set_default_timeout(120_000)
    page.goto(URL)
    page.wait_for_function("window.ready === true")
    for set_name, project_file in SETS.items():
        out = HERE / "out/backends" / set_name
        out.mkdir(parents=True, exist_ok=True)
        project = json.loads(project_file.read_text(encoding="utf8"))
        results = {b: node(b, project_file, out) for b in BACKENDS}
        runs[set_name] = {b: r and {k: v for k, v in r.items() if k != "results"} for b, r in results.items()}
        first = next(r for r in results.values() if r)
        for r in first["results"]:
            got = page.evaluate("([k, p]) => window.renderImage(k, p)", [r["key"], project])
            (out / f"{r['name']}.chrome.png").write_bytes(base64.b64decode(got["b64"]))
            (out / f"{r['name']}.chrome.json").write_text(json.dumps(got["tree"], indent=1))
            chrome = np.asarray(Image.open(out / f"{r['name']}.chrome.png").convert("RGB"), dtype=np.int16)
            for b, res in results.items():
                if not res:
                    continue
                mine = next(x for x in res["results"] if x["key"] == r["key"])
                tree_same = same_tree(json.loads((out / f"{r['name']}.{b}.json").read_text()), got["tree"])
                a = np.asarray(Image.open(out / f"{r['name']}.{b}.png").convert("RGB"), dtype=np.int16)
                d = np.abs(a - chrome).max(axis=2)
                blocks = int(solid(d > TOLERANCE).sum())
                Image.fromarray(np.clip(d * 8, 0, 255).astype(np.uint8)).save(out / f"{r['name']}.{b}.diff.png")
                rows.append({
                    "set": set_name, "key": r["key"], "backend": b, "tree": tree_same, "solid": blocks,
                    "edges": round(float((d > TOLERANCE).mean() * 100), 3), "max": int(d.max()),
                    "first_ms": mine["ms"], "warm_ms": mine["warm"],
                })
    browser.close()

for row in rows:
    ok = row["tree"] and row["solid"] == 0
    print(f"{'ok  ' if ok else 'FAIL'} {row['set']:6} {row['backend']:6} {row['key'][:58]:58} solid {row['solid']:7}  edges {row['edges']:6.3f}%  max {row['max']:3}  first {row['first_ms']:5} ms  warm {row['warm_ms']} ms")
print(json.dumps(runs, indent=1))
(HERE / "out/backends/results.json").write_text(json.dumps({"rows": rows, "runs": runs}, indent=1))
