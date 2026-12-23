# Listing Images

The Listing Images tab builds the listing's gallery: mockups (template × colour), canvas images and files (photos, videos) in the order Etsy shows them, the first being the thumbnail. The seller can adjust where the design sits on each template, open any image in a lightbox, and open an image in the image editor to add layers (text, images, stickers, shapes, graphic components). On a custom listing the image editor also chooses which sample proof each mockup prints.

## Sub-features

- `images-add-mockup` adds or removes a template's colour from the gallery through `Add media` → `Mockup templates`, with template search and labels.
- `images-add-file` adds a shared or listing file (photo or video) through `Files`, with at most 20 images and 2 videos.
- `images-order` reorders the gallery by dragging, and removes entries.
- `images-position` adjusts the design's position on a template for the whole listing, with reset and fit-within-limits.
- `images-lightbox` opens a gallery image full size and pages through them.
- `images-editor` opens an image in the `Image editor` dialog, with a filmstrip that switches image.
- `images-layers` adds text, image, sticker and shape layers to an image, saved beside the listing; the seller can upload their own stickers.
- `images-canvas` adds a blank square canvas image that only layers draw on.
- `images-component` adds a graphic component to an image (see [graphic components](./graphic-components.md)).
- `images-sample-picker` chooses the sample proof each mockup prints on a custom listing, in the image editor.

## How to get to it (user POV)

- Open a listing and choose the `Listing Images` tab (the `Listing images` section on phones).
- Hover a gallery tile and choose `Edit <label>`, or choose `Edit image` beside the preview pane, to open the image editor (`/listings/<name>/images/<entry id>`).

## Driving it with verify.py

Preconditions:

- A fresh launch. `take-a-hike-classic` has four `flat-lay-01` entries (black, blue-jean, ivory, moss). `take-a-hike` has the same four and, in a `--fake` run, no samples.
- Drive the steps from Gallery to File as one journey on `take-a-hike-classic`, in this order: the counts below assume it.

- **Gallery.** Open `/listings/take-a-hike-classic` and click `--css ".tabs .line-tab" --text "Listing Images"`. The gallery head reads `Listing gallery`, `4 of 20 images` and `0 of 2 videos`. Each `.rtile` shows `Edit <label>` (for example `Edit flat-lay-01 · black`) and `Remove <label>` on hover; the preview pane toggles `Remove from listing` / `+ Add to listing`.
- **Lightbox.** With `Adjust position` off and the tile `flat-lay-01 · black` selected, open the stage (`.preview-stage__open`). The caption reads `flat-lay-01 · black, preview 1 of 4`; `Next preview` moves on and Escape closes.
- **Remove.** Choose `Remove flat-lay-01 · moss`. `media` loses the moss entry.
- **Position.** Click the tile image `flat-lay-01 · black` (`.rtile img[alt='flat-lay-01 · black']`), then `--role switch --name "Adjust position"`. The text reads `Applies to all 3 flat-lay-01 colours in this listing` (moss is out). Focus `Design position — drag to move, arrow keys to nudge` (a journey: `locator.focus()`), then press ArrowRight three times (`locator.press("ArrowRight")`, or `verify.py browser press ArrowRight`). `template_positions.flat-lay-01.bounding_box` appears in `listing.yaml`; `Reset to template` removes it.
- **Re-add.** In the always-open `Add media` column (a heading, not a button), choose tab `Mockup templates` (`--exact`) in tablist `Add from`, open the `flat-lay-01` row (`.loc-tmpl__head`) and choose button `moss` (`--exact`). The entry returns at the end of `media`.
- **File.** Copy `tests/fixtures/video/valid-3s-512.mp4` to `<workspace>/common-media/size-guide.mp4`, switch to another tab and back so Listing Images reads the folder again, then choose `Files` (`--exact`) and `size-guide.mp4`. `media[1]` is `common-media/size-guide.mp4`, tagged `Featured · shown 2nd`.
- **Image editor.** Hover the tile `flat-lay-01 · black` and choose `Edit flat-lay-01 · black`. The URL becomes `/listings/take-a-hike-classic/images/<entry id>` and dialog `Image editor` opens with a filmstrip of the gallery's images, the canvas `.layer-canvas[data-ready='true']` and the dock `Select (V)`, `Text (T)`, `Image (I)`, `Sticker (S)`, `Shape (R)`, `Add component (L)`, `Undo (Ctrl Z)`, `Redo (Ctrl Shift Z)`, `Duplicate (Ctrl D)`, `Delete (Delete)`, plus `Full screen` and `Close`. A filmstrip button switches the image and the URL.
- **Text layer.** Choose `Text (T)`, click the canvas and type. `listings/take-a-hike-classic/layers/<entry id>.yaml` gains a text layer, the media entry gets `layers: ./layers/<entry id>.yaml`, and the tile shows a layer-count badge.
- **Sticker upload.** Under `Sticker (S)`, `Upload sticker` adds a PNG to `My stickers` and to the workspace's `stickers/` folder.
- **Canvas.** In the `Add media` column, choose `Add canvas image` (saved listings only). `media` gains `{id: canvas, canvas: square}`, labelled `Canvas`.
- **Sample picker.** On `take-a-hike`, after a sample's proofs exist ([customisation](./editor-customisation.md); a real run seeds `s1`), open a mockup in the image editor and pick in `combobox "Sample"` in its top bar. Each option reads `<sample> · <model>` (for example `Golden · GPT Image 2`), printing that sample's preferred proof. `media[0].sample` holds `{id, proof}` (for example `{id: s1, proof: v2}`), and the issue `Image 1: choose a sample for flat-lay-01 · black.` clears.
- **Proof.** Screenshot the gallery before and after, and read back `media`, `template_positions` and the `layers/` file.

## Gotchas

- The lightbox count and the `Applies to all N` note count what is in the gallery at that moment, so they change with step order.
- Copying a file into the workspace is setup for the step, not the feature: the seller adds files by dropping them on Files. Say which you did. The tab lists the folder when it opens, so a copied file shows only after switching tabs.
- `moss` and `Files` match other controls by substring; pass `--exact` (or `exact=True`).
- `Listing gallery` is a caption, not a region; scope to `.rtile` tiles instead.
- Before any proof exists, the custom listing's issue reads `Mockup photos print a sample's proof, and this listing has none yet. Add a sample on the Customisation tab and generate its proofs, or use your own photos.` (`Generate proofs for the samples on the Customisation tab` once a sample exists). `Image <n>: choose a sample for <template> · <colour>.` appears only after proofs exist, and the picker shows `No sample proofs yet` (disabled) until then. A choice that is no longer a sample's preferred proof, or names a removed one, shows disabled in red.
- On a custom listing, a newly added mockup gets the newest sample's preferred proof automatically, so the issue only shows for images added before any proof existed.
- A `--fake` run has no layers renderer, so tiles and the canvas may show the plain mockup or `Layers failed to render`. The `layers/<entry id>.yaml` write is the proof.
- A new text layer starts as `Your text`, and typing can land inside it (`Your teHello trailxt`); select all first if the exact text matters.
- Drag reordering uses Playwright `drag_to` between `.rtile` tiles, in a journey.
- Position nudges save about 400ms after the last key. Poll `listing.yaml`.
- On phones there is no preview pane or canvas: `Add media` opens a sheet, each tile has `Values for <label>` opening a `Values for <label>` sheet (the sample picker lives there), and tapping a tile shows the move bar (group `Move <label>`); see [phone](./phone.md).
