"""SPIKE, throwaway: copy a few sim-workspace listings into public/fixture, read-only.

    uv run python scripts/make_fixture.py [path-to-sim-workspace]

Reads listing.yaml, the cached mockup renders, designs and custom samples. Writes JPEG copies of the
renders (2048, q90), keyed-out PNG proofs, and public/fixture/listings.json. Never writes to the
workspace.
"""

import json
import sys
from pathlib import Path

import numpy as np
import yaml
from PIL import Image

HERE = Path(__file__).resolve().parent.parent
OUT = HERE / "public" / "fixture"
WORKSPACE = Path(sys.argv[1] if len(sys.argv) > 1 else r"C:\Users\Admin\naturally-inked-studio-workspace-sim")
LISTINGS = ["foo", "artistic-boho-raccoon", "artistic-calligraphy-capybara", "artistic-stained-glass-raccoon"]
MAX_IMAGES = 4


def short_title(title: str) -> str:
    return title.split(",")[0].strip()


# Comfort Colors 1717 swatches, approximate. The real app has no hex per colour yet; the prototype
# needs one for {listing.image.colour_hex}.
HEX = {
    "bay": "#b9c3a8", "berry": "#7c2a4a", "black": "#1f1f22", "blossom": "#f2c9d4", "blue-jean": "#5b6f8a",
    "blue-spruce": "#3e5a55", "brick": "#8e3b34", "butter": "#f3e3a3", "chalky-mint": "#a8dccb",
    "chambray": "#c4d4e4", "chili": "#a3302c", "crimson": "#9a2333", "crunchberry": "#e0629a",
    "espresso": "#4a3a30", "flo-blue": "#5b7fc7", "graphite": "#4b4b4f", "grey": "#9a9a98",
    "island-reef": "#8fd3c0", "ivory": "#f1ead8", "lagoon-blue": "#8ccfe0", "light-green": "#7f9a6e",
    "moss": "#5f6b45", "mustard": "#e2a83c", "navy": "#273449", "neon-pink": "#f25ca2",
    "orchid": "#c9b3d9", "pepper": "#55524f", "red": "#b3282d", "sapphire": "#2f8bbf",
    "violet": "#9b8cc4", "watermelon": "#e8606a", "white": "#f7f6f2", "yam": "#c46a2c",
}


def tones(workspace: Path, profile: str) -> dict:
    doc = yaml.safe_load((workspace / "garment-profiles" / f"{profile}.yaml").read_text(encoding="utf-8"))
    return doc.get("colors") or {}


def pretty(colour: str) -> str:
    return colour.replace("-", " ").title()


def key_out(src: Path, dst: Path) -> None:
    """The proofs sit on a flat magenta key; make it transparent (soft edge) and trim."""
    rgb = np.asarray(Image.open(src).convert("RGB"), dtype=np.float32)
    key = np.array([254, 0, 248], dtype=np.float32)
    dist = np.sqrt(((rgb - key) ** 2).sum(axis=2))
    alpha = np.clip((dist - 60) / 80, 0, 1) * 255
    rgba = np.dstack([rgb, alpha]).astype(np.uint8)
    im = Image.fromarray(rgba, "RGBA")
    bbox = im.getchannel("A").point(lambda a: 255 if a > 8 else 0).getbbox()
    if bbox:
        im = im.crop(bbox)
    im.thumbnail((1400, 1400))
    im.save(dst, optimize=True)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    listings = []
    for name in LISTINGS:
        folder = WORKSPACE / "listings" / name
        doc = yaml.safe_load((folder / "listing.yaml").read_text(encoding="utf-8"))
        out = OUT / name
        out.mkdir(exist_ok=True)
        title = doc["etsy"]["title"]
        tone_of = tones(WORKSPACE, doc.get("garment_profile", "comfort-colors-1717"))
        raw = {k: v for k, v in doc.items() if k not in ("media", "template_positions")}
        entry = {
            "name": name,
            "title": title,
            "shortTitle": short_title(title),
            "lead": ((doc["etsy"].get("description") or {}).get("lead")) or "",
            "section": doc["etsy"].get("section") or "",
            "kind": doc.get("kind", "stock"),
            "design": None,
            "designs": {},
            "raw": json.loads(json.dumps(raw, default=str)),
            "questions": [],
            "samples": [],
            "images": [],
        }
        # The design map as the real app keeps it: default, on-light/on-dark, or a colour's own key.
        for key, ref in (doc.get("design") or {}).items():
            if not ref or not (WORKSPACE / ref).exists():
                continue
            im = Image.open(WORKSPACE / ref).convert("RGBA")
            im.thumbnail((1400, 1400))
            file = "design.png" if key == "default" else f"design-{key}.png"
            im.save(out / file, optimize=True)
            entry["designs"][key] = f"fixture/{name}/{file}"
        entry["design"] = entry["designs"].get("default")
        custom = doc.get("custom") or {}
        entry["questions"] = [
            {"id": q["id"], "type": q["type"], "label": q["label"], "fills": q.get("fills") or q["id"]} for q in custom.get("questions", [])
        ]
        for sample_dir in sorted((folder / "samples").glob("s*")) if (folder / "samples").exists() else []:
            meta = json.loads((sample_dir / "sample.json").read_text(encoding="utf-8"))
            photo_q = next((q["id"] for q in entry["questions"] if q["type"] == "photo"), None)
            sample = {"id": meta["id"], "label": meta["label"], "answers": {}, "photo": None, "proofs": {}}
            for qid, answer in meta["answers"].items():
                if qid == photo_q:
                    im = Image.open(sample_dir / answer).convert("RGB")
                    im.save(out / f"{meta['id']}-photo.jpg", quality=90)
                    sample["photo"] = f"fixture/{name}/{meta['id']}-photo.jpg"
                else:
                    sample["answers"][qid] = answer
            for proof in meta["proofs"]:
                key_out(sample_dir / "proofs" / f"{proof['id']}.png", out / f"{meta['id']}-{proof['id']}.png")
                sample["proofs"][proof["id"]] = f"fixture/{name}/{meta['id']}-{proof['id']}.png"
            entry["samples"].append(sample)
        for media in doc["media"]:
            if not isinstance(media, dict) or "template" not in media:
                continue
            render = WORKSPACE / ".cache" / "renders" / name / media["template"] / f"{media['colour']}.png"
            if not render.exists():
                continue
            file = f"{media['id']}.jpg"
            Image.open(render).convert("RGB").save(out / file, quality=90)
            entry["images"].append(
                {
                    "key": f"{name}/{media['id']}",
                    "entryId": media["id"],
                    "template": media["template"],
                    "colour": media["colour"],
                    "colourName": pretty(media["colour"]),
                    "colourHex": HEX.get(media["colour"]),
                    "tone": tone_of.get(media["colour"]),
                    "sample": media.get("sample"),
                    "src": f"fixture/{name}/{file}",
                }
            )
            if len(entry["images"]) >= MAX_IMAGES:
                break
        listings.append(entry)
        print(name, len(entry["images"]), "images", len(entry["samples"]), "samples")
    (OUT / "listings.json").write_bytes(json.dumps(listings, indent=1).encode("utf-8"))


main()
