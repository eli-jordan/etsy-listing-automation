# Variants

The Variants tab sets the garment profile, shows the sizes it sells, picks the colours the listing sells and an optional design per colour, beside a preview of the design on the listing's mockup. On a custom listing the preview shows the newest sample's preferred proof instead of a fixed design.

## Sub-features

- `variants-profile` changes the garment profile, which turns on all of that profile's colours. The profile's sizes are shown read-only.
- `variants-colours` switches colours on and off (counted `N of M included`), removing their gallery images, own designs and price overrides, and filters by Dark and Light.
- `variants-layered-images` asks before a colour or profile change deletes gallery images that have layers.
- `variants-colour-design` gives one colour its own design file, and returns it to the automatic design.
- `variants-preview` previews any colour on the stage, and the choice survives a reload.
- `variants-sample-stage` shows a custom listing's newest sample's preferred proof on the stage, tagged `Sample · <label>`.

## How to get to it (user POV)

- Open any listing; Variants is the default tab.

## Driving it with verify.py

Preconditions:

- A fresh launch. `take-a-hike-classic` sells black, blue-jean, ivory and moss on `comfort-colors-1717`. In a `--fake` run `take-a-hike` has no samples; a real run seeds it sample `s1`.

- **Preview.** Run `verify.py browser goto /listings/take-a-hike-classic` and `verify.py browser click --role button --name "Preview ivory"`. The stage image (`.variants-preview .preview-stage img`) has alt `ivory on flat-lay-01`. Reload: ivory is still shown.
- **Own design.** With Black previewed, choose `Select different design for Black` and pick `take-a-hike.png` in dialog `Design for Black`. `design.black` is saved, the row reads `own design`, and the `.color-prints` card reads `Black prints take-a-hike …` with `Change` and `Use automatic design`. Choose `Use automatic design`: `design.black` is removed.
- **Colour off.** Run `verify.py browser click --role switch --name moss`. Wait for `moss` to leave `j.listing("take-a-hike-classic")["colors"]`. The status line reads `Removed 1 listing image for colours no longer sold.`, the moss gallery entry is gone from `media`, and the same save drops `design.moss` and `price_overrides.moss` if they were set.
- **Layered image.** Give a colour's gallery image a layer first ([editor-images](./editor-images.md)), then switch that colour off. Dialog `Remove an image with layers?` (or `Remove N images with layers?`) asks first: `Remove image` (or `Remove images`) goes ahead, `Cancel` keeps the colour.
- **Sample stage.** On `take-a-hike` with no samples, the stage image's alt reads `<colour> on flat-lay-01, where each order’s design prints` (typographic apostrophe). After a sample's proofs exist ([customisation](./editor-customisation.md); already true in a real run), return to Variants: the stage prints the newest sample's preferred proof. The image's alt reads `<colour> on flat-lay-01, printing the <label> sample` (for example `black on flat-lay-01, printing the Golden sample`), its source (decoded) contains `samples/<id>/proofs/`, and the tag reads `Sample · <label>` (`Sample · Golden`; `Sample · Biscuit` for the real run's seeded sample).
- **Proof.** Snapshot the colour list and screenshot the stage, and read back `colors`, `media` and `design`.

## Gotchas

- The stage image's `src` is URL-encoded; decode it before matching `samples/<id>/proofs/`.
- `Dark` and `Light` buttons appear only when the profile classifies its colours; use `exact=True`.
- The `Select different design for …` button capitalises the colour (`Moss`), while the switch uses the file name (`moss`). Only stock listings have the button, the `own design` tag and the `.color-prints` card.
- A colour the profile doesn't mark dark or light carries the tag `no tone`. With a profile that has no colour-matrix `preview_template`, the stage holds only the hint `Set preview_template on the garment profile to a colour-matrix mockup.`
- Changing the garment profile needs a second profile in `garment-profiles/`. A `--fake` run seeds only one, so there `variants-profile` reports a failure until a recipe adds a profile file; record that under this feature. A real run copies the live profiles, so it can be driven there.
- Scene previews are rendered from the last saved document. Wait for the save before comparing pictures.
