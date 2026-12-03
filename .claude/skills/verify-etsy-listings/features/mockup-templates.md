# Mockup Templates

Mockup Templates is the calibrator: for each mockup photo set the seller marks where the design goes (corner handles of a box, several boxes for multi-garment photos), checks the render on every colour, labels the template, and marks it calibrated. Templates using the Marigold renderer are prepared once by a local worker, after which the seller can edit the mask of what hides the print.

## Sub-features

- `calibrate-box` drags a design box's corners and saves `bounding_box`.
- `calibrate-preview` renders every colour and approves the template as calibrated.
- `calibrate-kind` picks a new photo folder's kind (single, colour-matrix, multiple) and starts calibrating.
- `calibrate-labels` adds and removes labels for template search.
- `calibrate-rename` renames a template.
- `marigold-prepare` switches the renderer to Marigold, prepares the template, then edits its mask.

## How to get to it (user POV)

- Choose `Mockup Templates` in the sidebar (`/templates`), then a template in the rail (`navigation "Templates"`).
- Choose `Calibrate next →` to step through uncalibrated templates.

## Driving it with verify.py

Preconditions:

- A fresh launch: `flat-lay-01`, `colour-chart-01` and `marigold-shirt` (renderer `photo-warp`). A real run prepares on the seller's installed Marigold worker (GPU, minutes); a `--fake` run uses the fake preparation runtime.

- **Box.** Open `/templates`, choose the rail row `.template-rail__item[data-template=flat-lay-01]`, and drag a `circle.quad-editor__handle` in a journey. The text `Saved` appears, and `bounding_box` changes in `mockup-templates/flat-lay-01/template.yaml`.
- **Preview.** Choose the `Preview` tab. Four `.preview-grid__tile` render. `Approve & mark calibrated` records the template's kind.
- **Labels.** In group `Labels`, choose `Add label`, type in textbox `Add a label` and press Enter. `labels:` appears in `template.yaml`; `Remove <label>` removes it.
- **Rename.** Double-click `.app__crumb`, fill `Template name` and press Enter. The folder moves.
- **Marigold.** Choose `marigold-shirt`, set select `Renderer` to `marigold` (`verify.py browser select --label Renderer --option marigold`), then choose `Prepare template`. `.mg-preparation .mg-status` reads `Ready`. Choose `Edit mask`; the text reads `Red = hidden print`. Drag on `Mask drawing area` and choose `Done`: `mask_edits` is saved in `template.yaml`.
- **Proof.** Screenshot before and after each change, and read back `template.yaml`.

## Gotchas

- There is no save button; every change autosaves. Wait for the `PUT /api/templates/<name>/config` response or the file, not the request.
- `calibrate-kind` needs a new template folder with photos and no `template.yaml`; copy synthetic PNGs into `mockup-templates/<new>/` first and say so.
- Real preparation needs the worker installed by `etsy-listings marigold setup` in the seller's home; a real run reads it from there. Without it, Prepare reports `Run etsy-listings marigold setup to install the native worker.`
- The colour select (`.app__bar-field select`) fills in asynchronously.
- The calibrator lists listings using a template's positions as a `note` and never edits them.
