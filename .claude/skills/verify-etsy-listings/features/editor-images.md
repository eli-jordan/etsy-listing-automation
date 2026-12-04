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

- A fresh launch. `take-a-hike-classic` has four `flat-lay-01` entries (black, blue-jean, ivory, moss). `take-a-hike` has the same four and, in a `--fake` run, no samples.
- Drive the first five steps as one journey on `take-a-hike-classic`, in this order: the counts below assume it.

- **Lightbox.** Open `/listings/take-a-hike-classic` and click `--css ".tabs .seg-opt" --text "Listing Images"`. With `Adjust position` off and the tile `flat-lay-01 · black` selected, open the stage (`.preview-stage__open`). The caption reads `flat-lay-01 · black, preview 1 of 4`; `Next preview` moves on and Escape closes.
- **Remove.** Choose `Remove flat-lay-01 · moss`. `media` loses the moss entry.
- **Position.** Click the tile image `flat-lay-01 · black` (`.rtile img[alt='flat-lay-01 · black']`), then `--role switch --name "Adjust position"`. The text reads `Applies to all 3 flat-lay-01 colours in this listing` (moss is out). Focus `Design position — drag to move, arrow keys to nudge` (a journey: `locator.focus()`), then press ArrowRight three times (`locator.press("ArrowRight")`, or `verify.py browser press ArrowRight`). `template_positions.flat-lay-01.bounding_box` appears in `listing.yaml`; `Reset to template` removes it.
- **Re-add.** Choose `Mockup templates` (`--exact`), open the `flat-lay-01` row (`.loc-tmpl__head`) and choose button `moss` (`--exact`). The entry returns at the end of `media`.
- **File.** Copy `tests/fixtures/video/valid-3s-512.mp4` to `<workspace>/common-media/size-guide.mp4`, switch to another tab and back so Listing Images reads the folder again, then choose `Files` (`--exact`) and `size-guide.mp4`. `media[1]` is `common-media/size-guide.mp4`, tagged `Featured · shown 2nd`.
- **Sample picker.** On `take-a-hike`, after a sample's proofs exist ([customisation](./editor-customisation.md); a real run seeds `s1`), pick a proof in `j.page.locator(".rtile").get_by_role("combobox", name="Sample printed on flat-lay-01 · black")`. Its options read `Choose a sample`, then `<sample> · Proof 1 · Nano Banana 2.1` and `<sample> · Proof 2 · GPT Image 2`. `media[0].sample` holds `{id, proof}` (for example `{id: s1, proof: v1}`), and the issue `Choose a sample for flat-lay-01 · black` clears.
- **Proof.** Screenshot the gallery before and after, and read back `media` and `template_positions`.

## Gotchas

- The lightbox count and the `Applies to all N` note count what is in the gallery at that moment, so they change with step order.
- Copying a file into the workspace is setup for the step, not the feature: the seller adds files by dropping them on Files. Say which you did. The tab lists the folder when it opens, so a copied file shows only after switching tabs.
- `moss` and `Files` match other controls by substring; pass `--exact` (or `exact=True`).
- The sample combobox's name is used on the tile and in the preview pane, so scope it to `.rtile`.
- Before any proof exists, the custom listing's issue reads `Mockup photos print a sample's proof, and this listing has none yet. Add a sample on the Customisation tab and generate its proofs, or use your own photos.` (`Generate proofs for the samples on the Customisation tab` once a sample exists). `Choose a sample for <template> · <colour>` appears only after proofs exist, and the picker shows `No sample proofs yet` until then.
- Drag reordering uses Playwright `drag_to` between `.rtile` tiles, in a journey.
- Position nudges save about 400ms after the last key. Poll `listing.yaml`.
- On phones there is no preview pane: `Add media` opens a sheet and tapping a tile shows a move bar; see [phone](./phone.md).
