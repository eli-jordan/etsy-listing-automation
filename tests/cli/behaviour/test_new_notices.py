"""What `new` tells the user on the way, and what it refuses before asking anything.

Subject: the notices and early refusals in ``cli.new``. The rows each picker
offers are ``test_new_picker.py``'s; the whole walk is ``test_new.py``'s.
"""

from __future__ import annotations

from pathlib import Path

import pytest
import typer

from etsy_listings.cli import new
from etsy_listings.core.clients.printify.fakes import FakeCatalogClient
from etsy_listings.core.clients.printify.models import (
    Blueprint,
    PrintAreaPlaceholder,
    PrintProvider,
    Variant,
    VariantOptions,
    VariantSet,
)
from etsy_listings.core.config.garment_profile import GarmentProfile
from etsy_listings.core.workspace.workspace import Workspace


def _variant(variant_id: int, size: str, width: int, height: int) -> Variant:
    return Variant(
        id=variant_id,
        title=f"Black / {size}",
        options=VariantOptions(color="Black", size=size),
        placeholders=(PrintAreaPlaceholder(position="front", width=width, height=height),),
    )


def test_the_shops_preferred_print_provider_is_the_first_row(
    workspace_root: Path, scripted
) -> None:
    script = scripted({"Print provider": "Monster Digital"})
    workspace = Workspace.discover(root_override=workspace_root)
    providers = [
        PrintProvider(id=1, title="Awkward Styles"),
        PrintProvider(id=29, title="Monster Digital"),
    ]

    new._pick_provider(workspace, providers)

    assert script.rows_for("Print provider")[0] == "Monster Digital"


def test_a_print_area_that_varies_by_garment_size_is_announced(capsys) -> None:
    variants = VariantSet(
        variants=(_variant(1, "S", 3600, 4800), _variant(2, "2XL", 4500, 5400)),
    )

    new._report_print_area_choice(variants)

    out = capsys.readouterr().out
    assert "3600x4800 to 4500x5400" in out
    assert "Recording the largest" in out


def _profile(colors: dict[str, str]) -> GarmentProfile:
    return GarmentProfile.model_validate(
        {
            "blueprint": {"brand": "Gildan", "model": "5000", "title": "Tee"},
            "print_provider": "Monster Digital",
            "placeholder": "front",
            "print_area": {"width": 4500, "height": 5400},
            "sizes": ["S", "M"],
            "colors": colors,
        }
    )


def test_every_new_listing_is_told_its_colours_start_off(capsys) -> None:
    new._report_starting_colours(
        "lifestyle-01", "single", ("gildan-5000", _profile({"black": "dark"})), 1
    )

    out = capsys.readouterr().out
    assert "starts with every colour off" in out
    assert "lifestyle-01 is a single-kind template: one image for the listing." in out
    assert "classifies none" not in out


def test_a_colour_matrix_template_waits_for_colours_before_it_has_images(capsys) -> None:
    new._report_starting_colours(
        "flat-lay-01", "colour-matrix", ("gildan-5000", _profile({"black": "dark"})), 1
    )

    assert "no images until colours are on" in capsys.readouterr().out


def test_a_garment_that_classifies_no_colour_says_variants_has_none_to_offer(capsys) -> None:
    new._report_starting_colours("flat-lay-01", "colour-matrix", ("gildan-5000", _profile({})), 3)

    out = capsys.readouterr().out
    assert "garment-profiles/gildan-5000.yaml classifies none of its 3 colours yet" in out


def test_a_design_saved_with_a_doubled_extension_is_a_warning_that_names_it(
    workspace_root: Path, capsys
) -> None:
    """Writing the listing before its artwork exists is a legitimate order, so
    a missing design only warns; a near-miss name is the likely cause."""
    (workspace_root / "designs" / "duke-java.png.png").write_bytes(b"")
    workspace = Workspace.discover(root_override=workspace_root)

    new._warn_if_design_missing(workspace, "duke-java")

    assert "Did you mean 'duke-java.png.png'?" in capsys.readouterr().out


def test_a_taken_listing_name_is_refused_before_any_question(
    workspace_root: Path, scripted
) -> None:
    """Creating the listing is the last thing `new` does; without the early
    check the whole wizard would run before saying no."""
    script = scripted({})
    workspace = Workspace.discover(root_override=workspace_root)

    tee = Blueprint(id=12, title="Unisex Heavy Cotton Tee", brand="Gildan", model="5000")

    with pytest.raises(typer.Exit):
        new.run_new(workspace, FakeCatalogClient([tee], {}, {}), "take-a-hike", "tshirt")

    assert script.asked == []
