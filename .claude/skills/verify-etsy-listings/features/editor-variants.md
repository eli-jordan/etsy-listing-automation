# Variants

The Variants tab sets the garment profile, the sizes and colours the listing sells, and an optional design per colour, beside a preview of the design on the listing's mockup. On a custom listing the preview shows the newest sample proof instead of a fixed design.

## Sub-features

- `variants-profile` changes the garment profile, which resets the colours to that profile's.
- `variants-colours` switches colours on and off, removing their gallery images, and filters by Dark and Light.
- `variants-colour-design` gives one colour its own design file.
- `variants-preview` previews any colour on the stage, and the choice survives a reload.
- `variants-sample-stage` shows a custom listing's newest sample proof on the stage, tagged `Sample · <label>`.

## How to get to it (user POV)

- Open any listing; Variants is the default tab.

## Driving it with verify.py

Preconditions:

- A fresh launch. `take-a-hike-classic` sells black, blue-jean, ivory and moss on `comfort-colors-1717`.

- **Colour off.** Run `verify.py browser goto /listings/take-a-hike-classic` and `verify.py browser click --role switch --name moss`. Wait for `moss` to leave `j.listing("take-a-hike-classic")["colors"]`. The status line reads `Removed 1 listing image for colours no longer sold.`, and the moss gallery entry is gone from `media`.
- **Preview.** Run `verify.py browser click --role button --name "Preview ivory"`. The stage image (`.variants-preview .preview-stage img`) has alt `ivory on flat-lay-01`. Reload: ivory is still shown.
- **Own design.** Choose `Select different design for Black` and pick a design in dialog `Design for Black`. `design.black` is set and the row reads `own design`. The seed has only `take-a-hike.png`, so upload a synthetic PNG first.
- **Sample stage.** On `take-a-hike`, add and generate a sample ([customisation](./editor-customisation.md)), then return to Variants. The stage's image source contains `samples/<id>/proofs/` and the tag reads `Sample · <label>`. With no samples, the stage shows the print area.
- **Proof.** Snapshot the colour list and screenshot the stage, and read back `colors`, `media` and `design`.

## Gotchas

- `Dark` and `Light` buttons appear only when the profile classifies its colours; use `exact=True`.
- The `Select different design for …` button capitalises the colour (`Moss`), while the switch uses the file name (`moss`).
- Changing the garment profile needs a second profile in `garment-profiles/`. The seed has one, so `variants-profile` reports a failure until a recipe adds a profile file; record that under this feature.
- Scene previews are rendered from the last saved document. Wait for the save before comparing pictures.
