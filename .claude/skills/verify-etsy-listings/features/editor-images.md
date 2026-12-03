# Listing Images

The Listing Images tab builds the listing's gallery: mockups (template × colour) and files (photos, videos) in the order Etsy shows them, the first being the thumbnail. The seller can adjust where the design sits on each template, open any image in a lightbox and, on a custom listing, choose which sample proof each mockup prints.

## Sub-features

- `images-add-mockup` adds or removes a template's colour from the gallery through `Mockup templates`, with template search and labels.
- `images-add-file` adds a shared or listing file (photo or video) through `Files`, with at most 20 images and 2 videos.
- `images-order` reorders the gallery by dragging, and removes entries.
- `images-position` adjusts the design's position on a template for the whole listing, with reset and fit-within-limits.
- `images-lightbox` opens a gallery image full size and pages through them.
- `images-sample-picker` chooses the sample proof each mockup prints on a custom listing.

## How to get to it (user POV)

- Open a listing and choose the `Listing Images` tab (`Images` on phones).

## Driving it with verify.py

Preconditions:

- A fresh launch. `take-a-hike-classic` has four `flat-lay-01` entries (black, blue-jean, ivory, moss). `take-a-hike` has the same four and no samples.

- **Remove and re-add.** Open `/listings/take-a-hike-classic`, click `--css ".tabs .seg-opt" --text "Listing Images"`, and choose `Remove flat-lay-01 · moss`. `media` loses the moss entry. Then choose `Mockup templates`, open the `flat-lay-01` row (`.loc-tmpl__head`) and choose button `moss`. The entry returns at the end of `media`.
- **Position.** Click the tile image `flat-lay-01 · black` (`.rtile img[alt='flat-lay-01 · black']`), then `--role switch --name "Adjust position"`. The text reads `Applies to all 4 flat-lay-01 colours in this listing`. Focus `Design position — drag to move, arrow keys to nudge` and press ArrowRight three times (a journey: `locator.press("ArrowRight")`). `template_positions.flat-lay-01.bounding_box` appears in `listing.yaml`; `Reset to template` removes it.
- **File.** Copy `tests/fixtures/video/valid-3s-512.mp4` to `<workspace>/common-media/size-guide.mp4`, choose `Files`, then `size-guide.mp4`. `media` gets `common-media/size-guide.mp4` at position 2, tagged `Featured · shown 2nd`.
- **Lightbox.** Open the stage (`.preview-stage__open`). The count reads `1 / 4`; `Next preview` moves on and Escape closes.
- **Sample picker.** On `take-a-hike`, add and generate a sample ([customisation](./editor-customisation.md)), then on Listing Images pick a value in `get_by_role("combobox", name="Sample printed on flat-lay-01 · black")`. `media[0].sample` holds `{id, proof}`. The issue `Choose a sample for flat-lay-01 · black` clears.
- **Proof.** Screenshot the gallery before and after, and read back `media` and `template_positions`.

## Gotchas

- Copying a file into the workspace is setup for the step, not the feature: the seller adds files by dropping them on Files. Say which you did.
- Drag reordering uses Playwright `drag_to` between `.rtile` tiles, in a journey.
- Position nudges save about 400ms after the last key. Poll `listing.yaml`.
- The sample picker shows `No sample proofs yet` until a samples run finishes.
- On phones there is no preview pane: `Add media` opens a sheet and tapping a tile shows a move bar; see [phone](./phone.md).
