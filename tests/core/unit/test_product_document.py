"""The product stage's applied document: what it holds, and what it refuses.

Two things that used to be separate and are the same subject. The document was
a bare `dict` read back with string keys, and the garment-change gate was a
function in `gates` reading that dict a second way. Both are now about
`AppliedProduct`, so both are tested here.

The bytes matter as much as the fields: this document is what `canonical_hash`
hashes, so a change in what it dumps is a change in every listing's
`input_hash` -- and therefore a re-apply of every product in the workspace.
"""

from __future__ import annotations

from pathlib import Path

from etsy_listings.core.config.printify_placement import CENTRED, PrintifyPlacement
from etsy_listings.core.engine.lock import canonical_hash
from etsy_listings.core.engine.stage import Blocked
from etsy_listings.core.engine.stages.product_document import (
    AppliedProduct,
    ArtworkGroup,
    PricedVariant,
    PrintifyProductDesired,
    check_garment_unchanged,
)

BLACK_S = PricedVariant(id=2, colour_slug="black", size="S", price=34900)
BLACK_M = PricedVariant(id=1, colour_slug="black", size="M", price=34900)
IVORY_S = PricedVariant(id=3, colour_slug="ivory", size="S", price=37900)


def _desired(*variants: PricedVariant, **overrides: object) -> PrintifyProductDesired:
    fields: dict[str, object] = {
        "title": "Take A Hike Tee",
        "description": "A retro sunset.",
        "blueprint_id": 706,
        "print_provider_id": 29,
        "position": "front",
        "variants": variants or (BLACK_M, BLACK_S),
        "groups": (
            ArtworkGroup(
                colours=("black", "ivory"),
                design=Path("design.png"),
                design_hash="sha256:abc",
            ),
        ),
        "currency": "NOK",
    }
    fields.update(overrides)
    return PrintifyProductDesired(**fields)  # type: ignore[arg-type]


# ------------------------------------------------------- what gets written


def test_the_document_does_not_depend_on_the_order_colours_were_resolved_in() -> None:
    """The catalog resolves colour-outer, size-inner, so the order a listing
    writes ``colors:`` in reaches every list in this document unless something
    stops it -- and this document is hashed.

    It was not stopped. ``print_areas[].variant_ids`` came out in resolution
    order, so reordering ``colors:`` in listing.yaml changed ``input_hash``
    and re-applied a product nothing about which had changed. Both lists are
    sorted now.
    """
    one = _desired(BLACK_M, BLACK_S, IVORY_S).applied()
    another = _desired(IVORY_S, BLACK_S, BLACK_M).applied()

    assert [v.id for v in one.variants] == [1, 2, 3]
    assert one.print_areas[0].variant_ids == [1, 2, 3]
    assert one == another


def test_the_print_areas_do_not_depend_on_the_order_the_colours_were_written_in() -> None:
    """The same rule, one level up -- and the level the first version missed.

    Groups come out in first-seen order on purpose, so the
    print areas follow the order the listing wrote ``colors:`` in. That is
    right for the payload and wrong for a document that is compared and
    hashed: moving a colour to the top of ``colors:`` reordered this list and
    made an unchanged product look changed. The test above only ever had one
    group, so it could not see this.
    """
    on_light = ArtworkGroup(colours=("ivory",), design=Path("l.png"), design_hash="sha256:l")
    on_dark = ArtworkGroup(colours=("black",), design=Path("d.png"), design_hash="sha256:d")

    one = _desired(groups=(on_light, on_dark)).applied()
    another = _desired(groups=(on_dark, on_light)).applied()

    assert [area.design_hash for area in one.print_areas] == ["sha256:d", "sha256:l"]
    assert one == another
    assert canonical_hash(one.model_dump(mode="json")) == canonical_hash(
        another.model_dump(mode="json")
    )


def test_the_document_hashes_the_same_as_the_dict_it_replaced() -> None:
    """The shape written to `state.lock.json`, pinned as a literal.

    Derived the way the code derives it, this test would pass for any shape at
    all -- including one that silently re-applies every product in every
    workspace on upgrade. So it is written out.

    ``colour_slug`` joined ``variants`` for ADR-0038: naming a colour Printify has
    since discontinued in a `ListChange("colors", removed=...)`
    needs the name recorded on the variant that carried it, since the id
    alone no longer resolves in the catalog once it's gone. Adding it changes
    every existing lockfile's `input_hash` once -- a conscious, one-time
    re-adopt (ADR-0023's guard adopts the existing product by title and
    description rather than duplicating it), not a silent one, which is
    exactly what pinning this literal is for.

    ``artwork`` left print areas for ADR-0053, which keys them by the design's
    content hash. That changes the literal but not the answer for an existing
    lockfile: the old key is read past (`test_a_print_area_written_before_a35_reads_the_same`).

    ``placement`` joined print areas for ADR-0062. Only the product stage's own
    comparison reads this document, and it never compares placements wholesale,
    so an older lockfile re-applies nothing
    (`test_a_print_area_written_before_placements_reads_as_centred`).
    """
    document = _desired(BLACK_M, BLACK_S).applied().model_dump(mode="json")

    assert document == {
        "title": "Take A Hike Tee",
        "description": "A retro sunset.",
        "blueprint_id": 706,
        "print_provider_id": 29,
        "position": "front",
        "variants": [
            {"id": 1, "price": 34900, "colour_slug": "black"},
            {"id": 2, "price": 34900, "colour_slug": "black"},
        ],
        "print_areas": [
            {
                "design_hash": "sha256:abc",
                "variant_ids": [1, 2],
                "placement": {"x": 0.5, "y": 0.5, "scale": 1.0, "angle": 0},
            }
        ],
    }


def test_a_print_area_written_before_placements_reads_as_centred() -> None:
    """Every product before ADR-0062 was sent the centred placement."""
    old = _desired(BLACK_M, BLACK_S).applied().model_dump(mode="json")
    for area in old["print_areas"]:
        del area["placement"]

    decoded = AppliedProduct.model_validate(old)

    assert [area.placement for area in decoded.print_areas] == [CENTRED]


def test_applied_records_the_placement_sent_for_each_design() -> None:
    sent = PrintifyPlacement(x=0.5, y=0.4, scale=0.8)

    document = _desired(BLACK_M, BLACK_S).applied({"sha256:abc": sent})

    assert [area.placement for area in document.print_areas] == [sent]


def test_a_print_area_written_before_a35_reads_the_same() -> None:
    """A lockfile from before ADR-0053 names each area's ``artwork`` key. Its hash
    and variant ids are what this version computes, so it decodes equal and
    an upgrade re-applies nothing."""
    wanted = _desired(BLACK_M, BLACK_S).applied()
    old = wanted.model_dump(mode="json")
    old["print_areas"] = [{"artwork": "default", **area} for area in old["print_areas"]]

    assert AppliedProduct.model_validate(old) == wanted


def test_a_document_round_trips_through_json_unchanged() -> None:
    """It goes to disk as JSON and comes back as one. A field that survived the
    dump and not the parse would show as a permanent diff."""
    wanted = _desired().applied()
    reparsed = AppliedProduct.model_validate(wanted.model_dump(mode="json"))

    assert reparsed == wanted
    assert canonical_hash(reparsed.model_dump(mode="json")) == canonical_hash(
        wanted.model_dump(mode="json")
    )


# ---------------------------------------------------- garment change


APPLIED = _desired().applied()


def test_an_unchanged_garment_passes() -> None:
    assert check_garment_unchanged(APPLIED, blueprint_id=706, print_provider_id=29) is None


def test_no_previous_apply_passes() -> None:
    """Nothing to have changed from. The first `apply` creates the product."""
    assert check_garment_unchanged(None, blueprint_id=706, print_provider_id=29) is None


def _refusal(blocked: Blocked | None) -> str:
    assert blocked is not None
    return blocked.message


def test_a_changed_blueprint_is_refused() -> None:
    """Printify answers 200 to a blueprint change and does nothing -- the
    quietest failure in that API. The only automated alternative is
    delete-and-recreate, which discards the Etsy listing's reviews and
    favourites to save retyping a short file."""
    message = _refusal(check_garment_unchanged(APPLIED, blueprint_id=6, print_provider_id=29))

    assert "706" in message
    assert "6" in message
    assert "new listing" in message


def test_a_changed_print_provider_is_refused() -> None:
    message = _refusal(check_garment_unchanged(APPLIED, blueprint_id=706, print_provider_id=99))

    assert "29" in message
    assert "99" in message


def test_both_changing_at_once_names_both() -> None:
    message = _refusal(check_garment_unchanged(APPLIED, blueprint_id=6, print_provider_id=99))

    assert "blueprint" in message
    assert "print provider" in message


# ------------------------------------------------------------ priced cells


def test_a_group_takes_only_the_variants_whose_colour_it_covers() -> None:
    """on-light/on-dark split: one product's variants partitioned
    across two print areas by colour. The group knows colours; only the stage
    knows which Printify ids those are."""
    desired = _desired(BLACK_M, BLACK_S, IVORY_S)
    dark_only = ArtworkGroup(
        colours=("black",),
        design=Path("dark.png"),
        design_hash="sha256:dark",
    )

    assert desired.variant_ids(dark_only) == (1, 2)


def test_prices_keyed_by_id_are_derived_not_stored() -> None:
    """`prices` used to be a field, with `price_labels` beside it to carry back
    the colour and size it had discarded. One list of cells answers both."""
    desired = _desired(BLACK_M, IVORY_S)

    assert desired.prices == {1: 34900, 3: 37900}
    assert [(v.colour_slug, v.size) for v in desired.variants] == [("black", "M"), ("ivory", "S")]
