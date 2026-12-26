"""A finished batch to review, like the design mockup's: ten listings made from one listing
template, the first three approved.

``uv run python -m tests.support.batch_review <dir>`` writes the workspace with photos and
artwork, for the simulator and for screenshots. Tests seed it with pictures of a few pixels.
"""

from __future__ import annotations

import argparse
import shutil
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from functools import cache
from io import BytesIO
from pathlib import Path
from typing import Any

import yaml
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

from etsy_listings.core.application.listing_edits import edit_listing
from etsy_listings.core.batches import (
    Batch,
    BatchRow,
    BatchStore,
    StagingStore,
    Upload,
    confirm,
    stage_pngs,
)
from etsy_listings.core.pinterest.render import SQUARE_SIZE
from etsy_listings.core.pinterest.video import encode
from etsy_listings.core.workspace.sqlite import close_all_dbs
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING, edit_garment_profile

LISTING_TEMPLATE = "comfort-tee"
LABEL = "Cottage & trail, spring"
GARMENT = "comfort-colors-1717"
FOLDED = "folded-with-hat"
"""The colour-matrix template: one image per colour the listing sells."""
SIZE_GUIDE, INFO_CARD = "common-media/size-guide.png", "common-media/info-card.png"
CLIP = "./clip.mp4"
"""Each listing's own video, so it isn't one of the batch's shared files."""
STANDARD_PLAN, SALE_PLAN = "pricing-plans/standard-tee.yaml", "pricing-plans/launch-sale.yaml"
DESCRIPTION = "common-copy/everyday-tee.md"
COPY = "---\ntitle: Everyday tee\ntargets: [description]\n---\nHeavyweight cotton, relaxed fit.\n"
REVIEWED = 3
MANY_COLOURS, OTHER_PRICE = "after-rain", "sourdough-era"

SIZES = ["S", "M", "L", "XL", "XXL", "XXXL"]
COLOURS = ["ivory", "blue-jean", "crimson", "yam", "white"]
MORE_COLOURS = ["bay", "pepper", "true-navy", "butter", "moss"]
DARK = {"blue-jean", "crimson", "bay", "pepper", "true-navy", "moss"}

SCENES: dict[str, tuple[str, float, float, float]] = {
    "woman-at-a-cafe": ("woman-holding-a-bag", 52, 42, 27),
    "woman-in-elevator": ("woman-in-elevator", 52, 47, 28),
    "woman-with-a-mug": ("woman-with-mug-and-blanket", 50, 43, 28),
    "man-by-blue-tiles": ("man-with-sunglasses-against-blue-tiles", 49, 52, 27),
    "woman-by-a-window": ("woman-sitting-cross-legged", 55, 49, 27),
    "man-with-tattoos": ("man-with-tattoos-standing", 50, 43, 31),
    "hanging-on-a-fence": ("hanging-on-fence", 49.5, 41, 31),
}
"""Template: its photo in the design assets, and where the print is in the mockup, as the centre
and width in per cent."""
FOLDED_PRINT = (49.0, 60.0, 43.0)

ASSETS = Path(__file__).resolve().parents[2] / "src/ui/design/assets"
FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"


@dataclass(frozen=True)
class Pictures:
    """What the batch's files show. ``design`` also sets the garment's print area."""

    photo: Callable[[str, str], Image.Image]
    """(mockup template, colour)"""
    design: Callable[[str], Image.Image]
    card: Callable[[str], Image.Image]
    clip: Callable[[str, Path], object]
    """Writes the design's video to the path."""


def _plain(size: tuple[int, int], mode: str = "RGB") -> Callable[..., Image.Image]:
    def draw(*names: str) -> Image.Image:
        shade = sum(ord(letter) * place for place, letter in enumerate("/".join(names), start=1))
        colour = (shade % 200 + 40, shade // 200 % 200 + 40, 120, 255)[: len(mode)]
        return Image.new(mode, size, colour)

    return draw


PLAIN = Pictures(
    photo=_plain((100, 100)),
    design=_plain((90, 108), "RGBA"),
    card=_plain((40, 40)),
    clip=lambda _, file: shutil.copyfile(FIXTURES / "video" / "valid-3s-512.mp4", file),
)


def seed_review_batch(root: Path, *, drafting: int = 0, pictures: Pictures = PLAIN) -> Batch:
    """Seed ``root``, a copy of the fixture workspace: one listing has another price, one twice
    the colours. ``drafting`` leaves that many queued for the AI, without their words.

    An app started with its lifespan drafts queued rows through its provider, which by default
    starts T3 threads: give it a fake one, or no lifespan."""
    words = _words()
    seed = _Seed(root, pictures, list(SCENES))
    batch = seed.batch(list(words))
    for row in batch.rows:
        seed.write(row, **words[row.name])
    seed.sell(MANY_COLOURS, [*COLOURS, *MORE_COLOURS])
    seed.edit(OTHER_PRICE, {"pricing_plan": SALE_PLAN})
    waiting = batch.rows[-1 - drafting : -1] if drafting else []
    for place, row in enumerate(batch.rows):
        if row in waiting:
            seed.edit(row.name, {"etsy": {"title": "", "tags": [], "description": _description()}})
            continue
        row.ai, row.reviewed = "done", place < REVIEWED
    seed.batches.save(batch)
    return batch


def seed_full_batch(root: Path) -> Batch:
    """The most a batch holds: 25 listings, each with Etsy's 20 images and a video."""
    seed = _Seed(root, PLAIN, [f"scene-{n:02}" for n in range(8)], [*COLOURS, *MORE_COLOURS])
    batch = seed.batch([f"design-{n:02}" for n in range(25)])
    words = list(_words().values())
    for place, row in enumerate(batch.rows):
        seed.write(row, **words[place % len(words)])
        row.ai = "done"
    seed.batches.save(batch)
    return batch


@cache
def _words() -> dict[str, dict[str, str]]:
    file = Path(__file__).with_name("batch_review_words.yaml")
    words: dict[str, dict[str, str]] = yaml.safe_load(file.read_text(encoding="utf-8"))
    return words


def _description(lead: str = "") -> dict[str, str]:
    return {"lead": lead, "ref": DESCRIPTION}


class _Seed:
    def __init__(
        self, root: Path, pictures: Pictures, scenes: list[str], colours: Sequence[str] = COLOURS
    ) -> None:
        self.root = root
        self.pictures = pictures
        self._write_shop()
        for scene in scenes:
            _, *box = SCENES.get(scene, ("", 50, 45, 30))
            self._mockup(scene, "single", ["ivory"], box)
        self._mockup(FOLDED, "colour-matrix", [*COLOURS, *MORE_COLOURS], FOLDED_PRINT)
        first, *rest = [{"template": FOLDED, "colour": colour} for colour in colours]
        media = [first, SIZE_GUIDE, *[{"template": s} for s in scenes], INFO_CARD, *rest]
        self._yaml(
            f"listing-templates/{LISTING_TEMPLATE}/template.yaml",
            {
                "garment_profile": GARMENT,
                "colors": list(colours),
                "pricing_plan": STANDARD_PLAN,
                "etsy": {"description": {"ref": DESCRIPTION}, "variation_images": FOLDED},
                "media": media,
            },
        )
        self.workspace = Workspace.discover(root_override=root)
        self.batches = BatchStore(self.workspace)

    def _write_shop(self) -> None:
        """The fixture's own listing is priced in its currency, so it goes."""
        shutil.rmtree(self.root / "listings" / FIXTURE_LISTING)
        (self.root / "designs" / f"{FIXTURE_LISTING}.png").unlink()
        shop = self.root / "shop.yaml"
        shop.write_text(shop.read_text(encoding="utf-8").replace("NOK", "USD"), encoding="utf-8")
        width, height = self.pictures.design(LISTING_TEMPLATE).size
        edit_garment_profile(
            self.root,
            GARMENT,
            print_area={"width": width, "height": height},
            preview_template=FOLDED,
            colors={c: "dark" if c in DARK else "light" for c in [*COLOURS, *MORE_COLOURS]},
        )
        for plan, lowest in ((STANDARD_PLAN, 24), (SALE_PLAN, 19)):
            prices = {size: f"{lowest + step}.99 USD" for step, size in enumerate(SIZES)}
            self._yaml(plan, {"garment_profile": GARMENT, "prices": prices})
        copy = self.root / DESCRIPTION
        copy.parent.mkdir(exist_ok=True)
        copy.write_text(COPY, encoding="utf-8")
        for card in (SIZE_GUIDE, INFO_CARD):
            self._png(card, self.pictures.card(Path(card).stem))

    def _mockup(self, name: str, kind: str, colours: list[str], box: Sequence[float]) -> None:
        folder = f"mockup-templates/{name}"
        for colour in colours:
            photo = self.pictures.photo(name, colour)
            self._png(f"{folder}/{'scene' if kind == 'single' else colour}.png", photo)
        self._yaml(
            f"{folder}/template.yaml",
            {
                "kind": kind,
                **({"colour": colours[0]} if kind == "single" else {}),
                "bounding_box": _print_box(photo.size, box),
                "renderer": {"type": "photo-warp"},
            },
        )

    def _png(self, path: str, picture: Image.Image) -> None:
        file = self.root / path
        file.parent.mkdir(parents=True, exist_ok=True)
        picture.save(file)

    def _yaml(self, path: str, document: dict[str, Any]) -> None:
        file = self.root / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(yaml.safe_dump(document, sort_keys=False), encoding="utf-8")

    def batch(self, designs: Sequence[str]) -> Batch:
        staging = StagingStore(self.workspace)
        files = [Upload(f"{name}.png", _png_file(self.pictures.design(name))) for name in designs]
        session = stage_pngs(staging, LISTING_TEMPLATE, files)
        staging.save(session.model_copy(update={"label": LABEL}))
        return confirm(self.workspace, staging, self.batches, session.id)

    def write(self, row: BatchRow, *, title: str, lead: str, tags: str) -> None:
        """The words, and the listing's own video second in its gallery, where Etsy wants it."""
        clip = self.workspace.listing_dir(row.name) / CLIP.removeprefix("./")
        self.pictures.clip(row.name, clip)
        first, *rest = self._media(row.name)
        words = {"title": title, "tags": tags.split(", "), "description": _description(lead)}
        self.edit(row.name, {"etsy": words, "media": [first, CLIP, *rest]})

    def sell(self, name: str, colours: list[str]) -> None:
        media = self._media(name)
        shown = {entry["colour"] for entry in media if isinstance(entry, dict)}
        more = [
            {"id": f"{FOLDED}-{colour}", "template": FOLDED, "colour": colour}
            for colour in colours
            if colour not in shown
        ]
        self.edit(name, {"colors": colours, "media": [*media, *more]})

    def _media(self, name: str) -> list[Any]:
        media: list[Any] = self.workspace.load_listing(name).model_dump(mode="json")["media"]
        return media

    def edit(self, name: str, patch: dict[str, Any]) -> None:
        refused = edit_listing(self.workspace, name, patch, batches=self.batches)
        assert refused is None, refused


def _png_file(picture: Image.Image) -> BytesIO:
    file = BytesIO()
    picture.save(file, format="PNG")
    file.seek(0)
    return file


def _print_box(photo: tuple[int, int], box: Sequence[float]) -> list[dict[str, float]]:
    x, y, width = (part / 100 * photo[0] for part in box)
    left, right, top, bottom = x - width / 2, x + width / 2, y - width * 0.6, y + width * 0.6
    corners = [(left, top), (right, top), (right, bottom), (left, bottom)]
    return [{"x": x, "y": y} for x, y in corners]


# ------------------------------------------------------- pictures to look at

PHOTO = 1200
FABRIC = {
    "bay": (150, 164, 150),
    "pepper": (86, 84, 84),
    "true-navy": (48, 58, 88),
    "butter": (246, 222, 150),
    "moss": (112, 116, 84),
}


def _blank(path: str) -> Image.Image:
    """A blank shirt from the design assets, without the colour's name in its corner."""
    with Image.open(ASSETS / path) as photo:
        return photo.convert("RGB").crop((28, 0, 453, 425))


def _shirt(template: str, colour: str) -> Image.Image:
    if template != FOLDED:
        photo = _blank(f"template-labels/{SCENES[template][0]}.jpg")
    elif colour not in FABRIC:
        photo = _blank(f"template-cards/folded-{colour}.jpg")
    else:
        photo = _dyed(FABRIC[colour])
    return photo.resize((PHOTO, PHOTO), Image.Resampling.LANCZOS)


def _dyed(fabric: tuple[int, int, int]) -> Image.Image:
    """The folded shirt in a colour nobody photographed: the shirt is what two photos of the
    same scene don't share."""
    white, red = (_blank(f"template-cards/folded-{c}.jpg") for c in ("white", "crimson"))
    shirt = ImageChops.difference(white, red).convert("L").point(lambda v: 255 if v > 70 else 0)
    dye = ImageChops.multiply(white, Image.new("RGB", white.size, fabric))
    return Image.composite(dye, white, shirt.filter(ImageFilter.GaussianBlur(1)))


def _artwork(name: str) -> Image.Image:
    """The design's name under a sun and two hills, in inks that show on light and dark."""
    canvas = Image.new("RGBA", (900, 1080))
    draw = ImageDraw.Draw(canvas)
    hue = sum(map(ord, name)) % 60
    sun, hills, ink = (224, 120 + hue, 60, 255), (70 + hue, 120, 96, 255), (190, 92 + hue, 70, 255)
    draw.ellipse((220, 90, 680, 550), fill=sun)
    draw.polygon([(90, 640), (340, 270), (560, 640)], fill=hills)
    draw.polygon([(380, 640), (600, 350), (810, 640)], fill=ink)
    for line, words in enumerate(name.split("-", 1)):
        text = words.replace("-", " ").upper()
        size = min(170, int(1300 / len(text)))
        draw.text((450, 760 + line * 170), text, ink, ImageFont.load_default(size), anchor="mm")
    return canvas


def _card(name: str) -> Image.Image:
    with Image.open(ASSETS / "batch-review" / f"{name}.webp") as card:
        return card.convert("RGB")


def _film(name: str, file: Path) -> None:
    """The design on a man's shirt, and then closer: five seconds."""
    template = "man-by-blue-tiles"
    _, x, y, width = SCENES[template]
    scene = _shirt(template, "ivory")
    print_ = _artwork(name)
    print_.thumbnail((PHOTO * width // 100, PHOTO))
    corner = (int(PHOTO * x / 100) - print_.width // 2, int(PHOTO * y / 100) - print_.height // 2)
    scene.paste(print_, corner, print_)
    closer = scene.crop((200, 250, 1000, 1050))
    encode([picture.resize(SQUARE_SIZE) for picture in (scene, closer)], file)


PHOTOS = Pictures(photo=_shirt, design=_artwork, card=_card, clip=_film)


def main() -> None:
    parser = argparse.ArgumentParser(description="Write a workspace with a batch to review.")
    parser.add_argument("directory", type=Path, help="a directory that doesn't exist yet")
    directory: Path = parser.parse_args().directory
    shutil.copytree(FIXTURES / "workspace", directory)
    batch = seed_review_batch(directory, pictures=PHOTOS)
    close_all_dbs()
    print(f"{directory}: /batches/{batch.id}/review")


if __name__ == "__main__":
    main()
