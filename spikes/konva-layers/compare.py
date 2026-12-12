"""SPIKE, throwaway: pixel diffs between renders, plus a side-by-side sheet."""

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).parent
PAIRS = {
    "konva node vs konva chrome": (HERE / "out/node.png", HERE / "out/chrome.png"),
    "konva chrome vs fabric chrome": (HERE / "out/chrome.png", HERE.parent / "fabric-layers/out/chrome.png"),
    "fabric node vs fabric chrome": (HERE.parent / "fabric-layers/out/node.png", HERE.parent / "fabric-layers/out/chrome.png"),
}
report = {}
for name, (a, b) in PAIRS.items():
    x = np.asarray(Image.open(a).convert("RGB"), dtype=np.int16)
    y = np.asarray(Image.open(b).convert("RGB"), dtype=np.int16)
    d = np.abs(x - y).max(axis=2)
    report[name] = {"pctOver3": round(float((d > 3).mean() * 100), 2), "maxDiff": int(d.max())}
    if name.startswith("konva node"):
        Image.fromarray(np.clip(d * 8, 0, 255).astype(np.uint8)).save(HERE / "out/diff-node-chrome.png")
print(json.dumps(report, indent=1))

tiles = [("Fabric · Node (Cairo)", HERE.parent / "fabric-layers/out/node.png"), ("Fabric · Chrome", HERE.parent / "fabric-layers/out/chrome.png"),
         ("Konva · Node (Skia)", HERE / "out/node.png"), ("Konva · Chrome", HERE / "out/chrome.png")]
crop = tuple(int(v) for v in (sys.argv[1].split(",") if len(sys.argv) > 1 else (1100, 0, 2048, 948)))
w = crop[2] - crop[0]
h = crop[3] - crop[1]
sheet = Image.new("RGB", (w * 2 + 30, (h + 50) * 2 + 10), "#f4ead8")
font = ImageFont.truetype("arial.ttf", 30)
for i, (label, p) in enumerate(tiles):
    x, y = (i % 2) * (w + 30), (i // 2) * (h + 60)
    ImageDraw.Draw(sheet).text((x + 6, y + 8), label, fill="#2b2622", font=font)
    sheet.paste(Image.open(p).convert("RGB").crop(crop), (x, y + 50))
sheet.save(HERE / "out/side-by-side.png")
