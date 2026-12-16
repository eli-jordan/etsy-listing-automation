"""Each proof has one picture (ADR-0068): every design is upscaled and cut out to its garment's
print area before it is saved, and ``scripts/cut_out_proofs.py`` does the same to the proofs
saved before that."""

from __future__ import annotations

import io
from pathlib import Path

import pytest
import yaml
from PIL import Image
from scripts.cut_out_proofs import cut_out_proofs

from etsy_listings.core.application.orders.design_files import print_ready
from etsy_listings.core.errors import RefusedError
from etsy_listings.core.orders import OrderStore
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.print_files import FakeUpscaler, approved_order, cut_design, key_design


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    """Its garment prints on a small area, not the T-shirt's, so designs must follow it."""
    path = workspace_root / "garment-profiles" / "comfort-colors-1717.yaml"
    profile = yaml.safe_load(path.read_text(encoding="utf-8"))
    profile["print_area"] = {"width": 1200, "height": 900}
    path.write_bytes(yaml.safe_dump(profile).encode())
    return Workspace.discover(root_override=workspace_root)


SMALL = cut_design(canvas=(1200, 900))


def test_a_design_is_saved_cut_out_at_the_garment_s_print_area(workspace: Workspace) -> None:
    upscaler = FakeUpscaler()

    ready = print_ready(workspace, LISTING, key_design(), upscaler)

    assert upscaler.calls == 1
    with Image.open(io.BytesIO(ready)) as image:
        assert (image.mode, image.size) == ("RGBA", (1200, 900))
        assert image.getpixel((0, 0)) == (0, 0, 0, 0)


@pytest.mark.parametrize(
    ("upscaler", "design", "reason"),
    [
        (FakeUpscaler("This computer has no working Vulkan GPU."), key_design(), "Vulkan GPU"),
        (FakeUpscaler(), key_design(background=(240, 240, 240)), "neither green nor magenta"),
        (FakeUpscaler(), b"not an image", "cannot identify"),
    ],
    ids=["upscale", "no key colour", "unreadable"],
)
def test_a_design_that_can_t_be_made_print_ready_is_refused(
    workspace: Workspace, upscaler: FakeUpscaler, design: bytes, reason: str
) -> None:
    with pytest.raises(RefusedError, match=reason):
        print_ready(workspace, LISTING, design, upscaler)


def test_the_script_cuts_out_every_saved_proof_once(workspace: Workspace) -> None:
    proofs = workspace.listing_samples_dir(LISTING) / "s1" / "proofs"
    (proofs / "history").mkdir(parents=True)
    old = [proofs / "v1.png", proofs / "history" / "v1-20261203T101112000000.png"]
    old[0].write_bytes(key_design())
    with Image.open(old[0]) as image:  # As some generators return it: RGBA, yet opaque.
        image.convert("RGBA").save(old[1])
    broken = proofs / "v2.png"
    broken.write_bytes(b"not an image")
    store = OrderStore(workspace)
    approved_order(store, 1, key_design())
    version = workspace.order_dir(1) / "versions" / "v1.png"
    cutouts = workspace.root / ".cache" / "mockup-cutouts"
    cutouts.mkdir(parents=True)
    upscaler = FakeUpscaler()

    planned = list(cut_out_proofs(workspace, upscaler, dry_run=True))

    assert upscaler.calls == 0
    assert old[0].read_bytes() == key_design()
    assert cutouts.is_dir()

    done = list(cut_out_proofs(workspace, upscaler, dry_run=False))

    assert done == planned
    assert [path.read_bytes() for path in (*old, version)] == [SMALL] * 3
    assert broken.read_bytes() == b"not an image"
    assert [line for line in done if "left alone: cannot identify" in line]
    assert not cutouts.exists()

    list(cut_out_proofs(workspace, upscaler, dry_run=False))

    assert upscaler.calls == 3
