"""Prepare a workspace for the layer editor (ADR-0073).

1. Gives gallery mockups their ids, and renames their Etsy image refs in the lockfiles.
2. Adds the seed graphic components the workspace lacks.
3. Replaces custom-metal-guitar-pet's three hand-made images with mockups carrying a Polaroid.
"""

from __future__ import annotations

import argparse
import json
import math
from collections.abc import Callable, Iterator, Mapping, Sequence
from dataclasses import dataclass
from functools import partial
from pathlib import Path
from typing import Any, Final, Literal

import yaml
from PIL import Image
from pydantic import ValidationError

from etsy_listings.core.config.layers import (
    ComponentCopy,
    GraphicComponent,
    LayerFile,
    component_document,
    layer_file_document,
    layer_ref,
)
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.config.media import SampleChoice, TemplateMediaEntry, new_entry_id
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.stage import StageApplyResult
from etsy_listings.core.engine.stages.etsy_media import (
    IMAGE_IDS_KEY,
    AppliedEtsyMedia,
    EtsyMediaStage,
)
from etsy_listings.core.errors import UserFacingError
from etsy_listings.core.layers.components import read_component
from etsy_listings.core.layers.files import yaml_bytes
from etsy_listings.core.orders.samples import list_samples, proof_file
from etsy_listings.core.workspace.atomic import write_bytes_atomic
from etsy_listings.core.workspace.listing_documents import (
    Document,
    ListingDocuments,
    with_entry_ids,
)
from etsy_listings.core.workspace.template_state import template_state
from etsy_listings.core.workspace.userpath import to_native_path
from etsy_listings.core.workspace.workspace import Workspace

SEEDS: Final = Path(__file__).parents[1] / "src/ui/src/layers/core/seeds.json"

LISTING: Final = "custom-metal-guitar-pet"


@dataclass(frozen=True)
class Replacement:
    """One hand-made image, and the mockup with a Polaroid that takes its place."""

    file: str
    template: str
    colour: str
    sample: SampleChoice
    corner: Literal["bottom-right", "top-right"]
    tilt: float
    """Degrees; positive turns the card clockwise."""
    side: float = 70
    """From the tilted card's outermost point to the right edge, in pixels of a 2048 px wide
    mockup; ``end`` and the card scale with the mockup's width too."""
    end: float = 70
    """The same, to the bottom or top edge."""
    scale: float = 1


# Correct a template, colour or sample here, or nudge a card with side, end, tilt and scale.
REPLACEMENTS: Final = (
    Replacement(
        file="./gallery/tank-mustard-with-photo.png",
        template="cc1717-woman-with-oversize-fit",
        colour="mustard",
        sample=SampleChoice(id="s2", proof="v2"),
        corner="bottom-right",
        tilt=6,
    ),
    Replacement(
        file="./gallery/taco-ivory-with-photo.png",
        template="cc1717-man-with-tattoos-standing",
        colour="ivory",
        sample=SampleChoice(id="s5", proof="v2"),
        corner="top-right",
        tilt=-5,
    ),
    Replacement(
        file="./gallery/salem-butter-with-photo.png",
        template="cc1717-hanging-on-fence",
        colour="butter",
        sample=SampleChoice(id="s4", proof="v2"),
        corner="bottom-right",
        tilt=5,
    ),
)
POLAROID: Final = "polaroid"
POLAROID_VALUES: Final = {"photo": "{listing.sample.first_image}", "caption": "your photo"}


def _ids_by_old_ref(document: Mapping[str, Any]) -> dict[str, str]:
    ids: dict[str, str] = {}
    for entry in document.get("media") or []:
        if isinstance(entry, dict) and "template" in entry:
            colour = entry.get("colour")
            old = entry["template"] if colour is None else f"{entry['template']}:{colour}"
            ids.setdefault(old, entry["id"])
    return ids


def _renamed(lock: Lockfile, ids: Mapping[str, str]) -> Lockfile:
    applied = lock.parse_applied_for(EtsyMediaStage.name, AppliedEtsyMedia)
    if applied is None:
        return lock

    def follow(ref: str) -> str:
        return ids.get(ref, ref)

    followed = AppliedEtsyMedia(
        manifest=tuple(e.model_copy(update={"ref": follow(e.ref)}) for e in applied.manifest),
        variation_images={c: follow(ref) for c, ref in applied.variation_images.items()},
    )
    known: dict[str, int] = lock.remote.get(IMAGE_IDS_KEY) or {}
    moved = {follow(ref): image for ref, image in known.items()}
    if followed == applied and moved == known:
        return lock
    return lock.fold(
        EtsyMediaStage.name,
        StageApplyResult(applied=followed.model_dump(mode="json"), remote={IMAGE_IDS_KEY: moved}),
    )


def migrate_listing(workspace: Workspace, name: str, *, dry_run: bool) -> str:
    documents = ListingDocuments(workspace)
    with documents.lock(name):
        current = documents.read(name)
        identified = with_entry_ids(current)
        if identified == current:
            # A second run: the refs may already be ids, which an old ref can spell.
            return "gallery ids are already there"
        path = workspace.lock_file(name)
        lock = Lockfile.read(path)
        renamed = None if lock is None else _renamed(lock, _ids_by_old_ref(identified))
        if not dry_run:
            if renamed is not None and renamed is not lock:
                renamed.write(path)
            documents.edit(name, lambda _: identified)
    refs = "renaming image refs" if renamed is not lock else "no image refs to rename"
    return f"adding gallery ids, {refs}"


def _seeds() -> dict[str, GraphicComponent]:
    documents = json.loads(SEEDS.read_bytes())
    return {seed["id"]: GraphicComponent.model_validate(seed) for seed in documents}


def seed_components(workspace: Workspace, *, dry_run: bool) -> str:
    added = []
    for component_id, seed in _seeds().items():
        path = workspace.graphic_component_file(component_id)
        if path.exists():
            continue
        added.append(component_id)
        if not dry_run:
            path.parent.mkdir(parents=True, exist_ok=True)
            write_bytes_atomic(path, yaml_bytes(b"", component_document(seed)))
    if not added:
        return "graphic components: every seed is already there"
    return f"graphic components: adding {', '.join(sorted(added))}"


class LeftAloneError(UserFacingError):
    """Why an image can't be replaced as the table says."""


def _expect(condition: object, otherwise: str) -> None:
    if not condition:
        raise LeftAloneError(otherwise)


def _polaroid_component(workspace: Workspace) -> GraphicComponent:
    """The workspace's own, or the seed a dry run has not written."""
    if not workspace.graphic_component_file(POLAROID).exists():
        return _seeds()[POLAROID]
    component = read_component(workspace, POLAROID).value
    names = {variable.name for variable in component.variables}
    _expect(
        names >= POLAROID_VALUES.keys(),
        "this workspace's Polaroid component has no photo or caption variable",
    )
    return component


def _check_sample(workspace: Workspace, listing: Listing, choice: SampleChoice) -> None:
    sample = next((s for s in list_samples(workspace, LISTING) if s.id == choice.id), None)
    if sample is None:
        raise LeftAloneError(f"the listing has no sample {choice.id}")
    _expect(
        proof_file(workspace, LISTING, choice).is_file(),
        f"sample {choice.id} has no proof {choice.proof}",
    )
    questions = listing.custom.questions if listing.custom else []
    first = next((question.id for question in questions if question.type == "photo"), "")
    photo = sample.answers.get(first)
    folder = workspace.listing_samples_dir(LISTING) / sample.id
    _expect(photo and (folder / photo).is_file(), f"sample {choice.id} has no photo")


def _mockup_size(workspace: Workspace, template: str, colour: str) -> tuple[int, int]:
    template_state(workspace, template).require()
    photo = workspace.scene_photo(template, colour).path
    _expect(photo.is_file(), f"the mockup template {template} has no {colour} photo")
    with Image.open(photo) as opened:
        size: tuple[int, int] = opened.size
    return size


def _polaroid(
    component: GraphicComponent, wanted: Replacement, mockup: tuple[int, int]
) -> LayerFile:
    """One linked copy, placed by its centre, with ``side`` and ``end`` between the tilted card
    and the mockup's edges."""
    width, height = mockup
    unit = width / 2048
    scale = round(wanted.scale * unit, 4)
    cos, sin = (f(math.radians(abs(wanted.tilt))) for f in (math.cos, math.sin))
    card_width, card_height = component.size
    from_side = wanted.side * unit + (card_width * cos + card_height * sin) / 2 * scale
    from_end = wanted.end * unit + (card_height * cos + card_width * sin) / 2 * scale
    defaults = {variable.name: variable.default for variable in component.variables}
    copy = ComponentCopy(
        id=POLAROID,
        type="component",
        component=POLAROID,
        x=round(width - from_side),
        y=round(from_end if wanted.corner == "top-right" else height - from_end),
        rotation=wanted.tilt,
        scale=scale,
        values={k: v for k, v in POLAROID_VALUES.items() if defaults[k] != v},
    )
    return LayerFile(layers=[copy])


def _write_both(workspace: Workspace, entry_id: str, layers: LayerFile, document: Document) -> None:
    """The layer file first, so the gallery never names one that isn't there; it goes again if
    the listing can't be written."""
    path = workspace.layer_file(LISTING, entry_id)
    data = yaml_bytes(b"", layer_file_document(layers))
    # The same bytes are from a run that was killed before it wrote the listing.
    _expect(
        not path.exists() or path.read_bytes() == data,
        f"layers/{path.name} already exists",
    )
    path.parent.mkdir(exist_ok=True)
    write_bytes_atomic(path, data)
    try:
        ListingDocuments(workspace).edit(
            LISTING, lambda _: document, validate=True, layers={entry_id: layer_ref(entry_id)}
        )
    except BaseException:
        path.unlink()
        raise


def replace_image(workspace: Workspace, wanted: Replacement, *, dry_run: bool) -> str:
    documents = ListingDocuments(workspace)
    with documents.lock(LISTING):
        document = with_entry_ids(documents.read(LISTING))
        media: list[Any] = document.get("media") or []
        _expect(
            wanted.file in media,
            "it is not in the gallery (already replaced, or changed by hand)",
        )
        times = media.count(wanted.file)
        _expect(times == 1, f"it is in the gallery {times} times")
        _check_sample(workspace, documents.validated(document), wanted.sample)
        component = _polaroid_component(workspace)
        layers = _polaroid(
            component, wanted, _mockup_size(workspace, wanted.template, wanted.colour)
        )
        taken = [entry["id"] for entry in media if isinstance(entry, dict) and "id" in entry]
        entry_id = new_entry_id(taken, wanted.template, wanted.colour)
        entry = TemplateMediaEntry(
            id=entry_id,
            template=wanted.template,
            colour=wanted.colour,
            sample=wanted.sample,
        )
        position = media.index(wanted.file)
        media[position] = {"id": entry_id, **entry.model_dump(mode="json")}
        if not dry_run:
            _write_both(workspace, entry_id, layers, document)
    return f"image {position + 1} becomes the mockup {entry_id} with a Polaroid"


def _reported(step: Callable[[], str]) -> str:
    """What ``step`` did, or why it left its listing or image alone."""
    try:
        return step()
    except ValidationError as exc:
        problems = "; ".join(error["msg"] for error in exc.errors())
        return f"left alone: {exc.title} is not valid: {problems}"
    except (UserFacingError, yaml.YAMLError, OSError, UnicodeDecodeError) as exc:
        return f"left alone: {' '.join(str(exc).split())}"


def replace_images(workspace: Workspace, *, dry_run: bool) -> Iterator[str]:
    if not ListingDocuments(workspace).exists(LISTING):
        yield f"{LISTING}: no such listing, so there are no images to replace"
        return
    for wanted in REPLACEMENTS:
        done = _reported(partial(replace_image, workspace, wanted, dry_run=dry_run))
        yield f"{LISTING}: {wanted.file}: {done}"


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("workspace")
    parser.add_argument("--dry-run", action="store_true", help="report, and write nothing")
    args = parser.parse_args(argv)
    workspace = Workspace.discover(root_override=to_native_path(args.workspace))
    dry_run: bool = args.dry_run

    def report(line: str) -> None:
        print(("[dry run] " if dry_run else "") + line)

    for name in workspace.listing_names():
        if ListingDocuments(workspace).exists(name):
            done = _reported(partial(migrate_listing, workspace, name, dry_run=dry_run))
            report(f"{name}: {done}")
    report(seed_components(workspace, dry_run=dry_run))
    for line in replace_images(workspace, dry_run=dry_run):
        report(line)


if __name__ == "__main__":
    main()
