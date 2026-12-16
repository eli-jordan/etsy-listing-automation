# Listing configuration rules

The validators define exact fields. This page explains the precedence and
resolution rules that are easy to miss when reading a YAML example.

## Prices

A price carries the Etsy shop's currency. For one colour and size, resolution
tries the listing's colour-specific `price_overrides`, then its per-size
`prices`, then the referenced pricing plan's colour override and per-size
price. A pricing plan can supply a shared starting table while a listing
overrides only the cells it needs. A missing price is an error after all four
sources have been tried.

`pricing_plan` is a path reference, using the same
[workspace and owner roots](workspace-references.md) as design files. Loading
it belongs to the caller; the listing model resolves prices from an already
loaded plan. See [listing.py](../../src/etsy_listings/core/config/listing.py) and
[pricing_plan.py](../../src/etsy_listings/core/config/pricing_plan.py).

The `new` wizard can convert Printify's USD production cost into the shop
currency to help choose a retail price. Saved prices remain explicit amounts;
deployment never performs that conversion. Price-above-cost checks use the
live product's cost, because the catalog does not provide it reliably.

## Artwork and media

For a garment colour, artwork resolution tries the listing's explicit colour
override, then the template placement's artwork override, then an
`on-light` or `on-dark` key matching the garment profile's colour tone, then
the sole design key if there is exactly one. An explicit key that is absent
from the design map refuses the operation. Rendering and Printify product
creation share this resolver so the photograph and printed shirt use the same
file. See [placement.py](../../src/etsy_listings/core/engine/stages/placement.py) and
the [rendering specification](../features/multi-placement-rendering-20260903/spec.md).

`colors` chooses sellable variants. `media` chooses which mockup scenes render
and the Etsy gallery order. Selecting a colour alone does not request a photo.
The [gallery and path decisions](../adr/README.md) explain image/video ordering
and reusable versus listing-local assets.

A mockup entry may name its layers with `layers: ./layers/<entry id>.yaml`, and
`fields:` holds the listing's typed values those layers read as
`{listing.field.<name>}`. Saving an image's layers writes the file and the key;
removing the entry deletes the file. A missing or unreadable file, any other
path, a file two entries share, an unknown graphic component and `{var.*}`
outside a component block deploy. See the
[layer editor specification](../features/layer-editor-20261213/spec.md) and
[layers.py](../../src/etsy_listings/core/config/layers.py).

A requested colour that matches no catalog colour is refused. A requested
size that no colour offers is also refused. A missing colour/size cell is
reported and skipped, because the printer may offer a sparse matrix. See
[resolve.py](../../src/etsy_listings/core/clients/printify/resolve.py).

## Printify print placement

`printify_placement` is optional and keyed like `design`. Each entry pins where
that design prints in its Printify print area, in Printify's own coordinates:
`x` and `y` place the design's centre as fractions of the print area's width
and height, `scale` is the design's width as a fraction of the print area's
width, and `angle` is in degrees (default 0). A key that names no design is
refused, as are two keys that print the same file with different placements,
because Printify prints that file from one print area.

A design with no entry keeps whatever placement its Printify print area has:
an update re-sends Printify's current values instead of centring the design,
and moving it in Printify is not drift. A pinned design moved in Printify is
drift. `plan` warns, apply moves it back, and the deploy page's "Use
Printify's placement" pins Printify's values in the listing instead. See
[ADR-0062](../adr/0062-keep-printify-placement-unless-the-listing-pins-one.md)
and [product_placement.py](../../src/etsy_listings/core/engine/stages/product_placement.py).

## Etsy resource names

A shop section is chosen by name per listing; it has no shop-wide default.
The Details editor can create a section through the signed-in Etsy client and
then save its returned name. That explicit action requires `shops_w`; an
unresolvable configured name still refuses deployment rather than creating one.
A shipping profile is also named by its title, with a listing override over
the shop default. Return policies have no title, so they are matched by their
return, exchange and deadline terms. These resources resolve against the live
shop once per run, and a name or terms miss refuses the listing instead of
choosing another resource. See
[shopcatalog.py](../../src/etsy_listings/core/clients/etsy/shopcatalog.py) and the
[Etsy specification](../features/etsy-listing-20260910/spec.md).

## Custom listings

`kind: custom` makes a design for each order from the listing's `custom:`
block; a listing without `kind` is `stock`. The kind is never inferred from
the block, so `kind: custom` without `custom:`, or `custom:` on a stock
listing, is an issue on the editor's Customisation tab rather than a silent
stock listing. `style_reference` is a path reference resolved like `design`.
`proof_mockup.position` has the shape of a `template_positions` entry, and
without it proofs use the template's own geometry. `proofs` defaults to one
`nano-banana-2.1` and one `gpt-image-2` row.

The Customisation tab also refuses more than five questions or more than one
photo question, a `{placeholder}` in the brief that no question `fills`, a
style reference or proof mockup template that does not exist, fewer than one
or more than four proof rows, and a model the design skill cannot run. The
reply and print-anyway hours are shop-wide in `settings.yaml`'s `custom_designs:`
section. Each buyer message's shop default is
`common-copy/buyer_messages/default-<kind>.md`, which `setup` copies in.
`custom.messages.<kind>` overrides one for this listing: `{ref: common-copy/...}`
names another `buyer-message` file, `{text: ...}` is text written for the listing,
which may use its text and choice questions' `fills` as placeholders. See
[custom_listing.py](../../src/etsy_listings/core/config/custom_listing.py),
[custom_designs.py](../../src/etsy_listings/core/config/custom_designs.py) and
the [technical design](../features/customizable-designs-20261201/technical-design.md).
