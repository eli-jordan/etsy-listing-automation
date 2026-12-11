# Gallery overlays interactions and mockup reference

Status: agreed with the seller on 2026-12-11. This document covers the behaviour a screenshot can't
explain and says which mockup code to copy. The [spec](spec.md) owns what the feature does. If the
two disagree, the spec wins and this document gets corrected.

The source is the marver board **Gallery overlays**, built from
[`src/ui/design/scenes/gallery-overlays/`](../../../src/ui/design/scenes/gallery-overlays/). To play
it:

1. run `npx marver dev` from `src/ui`;
2. open the printed URL and select the board;
3. press **P** and start on **Images tab, gallery strip**.

Every frame is 1920 × 1080 (`monitor`). Earlier rounds are on the `archive` board as
`gallery-overlays-v1` and `-v2`. They are history, not the design.

| Frame | Shows | Clicks go to |
|---|---|---|
| `current` | The Images tab as it is today, for comparison | — |
| `strip` | The gallery strip: colour chips add images, and each tile has one **Edit** | `chip-menu`, `edit` |
| `chip-menu` | The menu on a selected chip | `strip` |
| `chip-remove` | Remove on a chip with two images: pick which one goes | `strip` |
| `edit` | The edit dialog: layers, preview, properties | `image-picker`, `strip` |
| `edit-same-corner` | The dialog with a second Polaroid moved into a used corner, showing the overlap line | `strip` |
| `image-picker` | Choosing a Polaroid's image | `upload-clash`, `edit` |
| `upload-clash` | Uploading a name `common-media/` already has | `edit` |
| `two-overlays` | An image with two Polaroids, after Save | `edit` |
| `stock-picker` | The picker on a stock listing (no samples) | `edit` |
| `photo-removed` | A Polaroid whose sample was removed | `edit` |

Shirts, samples and photos in the frames are fixtures.

## What to copy and what not to

- **Copy:**
  - the dialog layout in `edit.tsx` (styles `.go-edit`, `.go-b__*`);
  - `PolaroidForm`, `ImagePicker` and `ClashDialog` in `_overlays.tsx`;
  - the chip menu and remove list in `_chips.tsx`;
  - the tile's **Edit** button and overlay badge in `strip.tsx`;
  - the copy and hints, word for word.

  The mockups already use the app's `Dialog`, `Menu`, `MenuItem`, `Tabs` and `Segmented`; keep
  using them.
- **Don't copy:**
  - `_page.tsx` (`EditorScreen`), which is a stand-in for the real editor and shell;
  - the sidebar;
  - the shirt colours, which are a tint over one photo;
  - `Picture` in `_overlays.tsx`, which fakes the composite in CSS. The real preview is the
    server's render of the draft (technical design, *Preview*).
  - `_data.ts`, which is fixtures.
- **Styles:** `_go.css` names its classes `go-*`. Move what you copy into the editor's own
  stylesheet under the editor's naming, and reuse existing tokens and classes (`btn`, `hint`,
  `input`, `go-label` → the editor's label class) rather than adding new ones.

## The gallery strip

Templates are listed as today, with one chip per colour the listing sells.

- **An unselected chip** adds that colour's mockup at the end of the gallery, as today. On a
  custom listing it prints the newest proof across the samples (today's `defaultSample`). It has
  no overlays.
- **A selected chip** opens a small menu (`chip-menu`) and doesn't remove straight away:
  - **+ Add another <colour> image** adds another plain mockup in that colour at the end of the
    gallery. It is disabled at Etsy's 20-image limit, with the reason as its title.
  - **Remove** (**Remove…** when there are several), the menu's danger row. If the colour has one
    image, Remove deletes it. If it has several, Remove expands a "Which one?" list inside the
    menu (`chip-remove`). Each row shows a thumbnail, a label ("plain", "with Polaroid · bottom
    right", "with 2 Polaroids") and the image number, and the row you click is removed.
- The template card and the template list both clip their contents, so the menu needs a popover
  layer that escapes the clipping. The prototype's `overflow: visible` override in `_go.css` is a
  stand-in; don't copy it.
- **A count** appears on a selected chip when its colour has more than one image: `Mustard ·2`.
- Turning a colour off in the Variants tab still removes every image in that colour, as today.

**Tiles:** a mockup tile keeps its thumbnail, position, drag-to-reorder and remove button. Two things
change:

- the per-tile sample select is gone, and **Edit** opens the edit dialog for that image;
- a tile with overlays shows a small camera badge, with a count when there's more than one.

## The edit dialog

`Dialog` titled **Edit image**, with three panes. Nothing reaches the listing until **Save**.

- **Header line:** "Image 3 · Folded · mustard" with a lock icon, titled "Set where the image was
  added: the template list". Template and colour can't change here.
- **Layers** (left), topmost first, as in a design tool:
  - **+ Add** opens a menu with one item, **Polaroid** ("One image on a tilted white card"). It
    adds a Polaroid at the top, in the bottom-right corner, and selects it. On a custom listing its
    image starts as the photo of the mockup's sample, if that sample has a photo. Otherwise it
    starts with no image.
  - each Polaroid row shows its image thumbnail, "Polaroid" and its corner, plus **Move up** and
    **Move down**, disabled at the ends. Moving changes paint order.
  - the **Mockup** row is always last, with a lock ("Always at the bottom"), and shows "prints s2 ·
    proof v2".
- **Preview** (centre): the server's render of the draft entry, at the dialog's size. It updates
  after each change, with the previous picture kept until the new one arrives.
- **Properties** (right), for the selected layer:
  - **Mockup**: template and colour as text, then **Sample** as a radio group of proof
    thumbnails grouped by sample, and a hint naming the samples with no proofs yet. A stock
    listing shows only template and colour.
  - **Polaroid**:
    - **Remove**, a ghost button with a trash icon, which selects Mockup afterwards;
    - **Image**: a thumbnail, its label, and **Choose…** (no image yet) or **Change…**. Either
      opens the image picker;
    - **Caption**: a text input with the placeholder "No caption" and the hint "Handwritten under
      the photo. About 20 characters fit.";
    - **Corner**: a 2 × 2 radio group. Every corner can be chosen. When another overlay already
      uses the chosen corner, the hint reads "Another overlay is already in this corner; they'll
      overlap.";
    - **Fit**: segmented Fill / Whole, with its hint.
- **Footer:** **Cancel** (ghost) and **Save** (primary). Save is disabled until something changes
  and while any Polaroid has no image. Escape or Cancel discards the draft. Save writes the entry
  in place: same position, same id.

## The image picker

`Dialog` titled **Choose the Polaroid's image**, with tabs:

| Tab | Shows | Notes |
|---|---|---|
| Sample photos | Each sample that has a photo | Custom listings only. Hint: "A sample's photo follows the sample: replace the photo and this image updates." |
| Sample proofs | Proofs grouped by sample | Custom listings only. Picking one sets Fit to Whole. |
| Media library | A search box, then **This listing** (`./` files) and **Shared · common-media** | Images only, no videos. |
| Upload new | A drop zone, **Choose a file…**, a **Save as** name field prefilled from the file name, and **Upload and use** | Hint: "Saved to common-media/, so any listing can use it." |

Picking anything other than a proof sets Fit to Fill. The user can change Fit afterwards. On a stock
listing (`stock-picker`) the sample tabs are gone, the picker opens on Media library, and it shows
the hint "Sample photos and proofs are only on custom listings."

**Name clash** (`upload-clash`): if `common-media/` already has the name, a dialog says
"common-media/ already has an image with this name." It shows both images side by side and says how
many listings use the existing one ("3 listings"). Its actions are:

- **Save as <name>-2.png**: primary, and the default;
- **Overwrite**: red;
- **Cancel**.

## Two overlays

A second Polaroid works like the first (`two-overlays`). With more than one, the layer list adds
the hint "Painted top to bottom: the last one sits on top." Two Polaroids in the same corner are
allowed and drawn on top of each other. The corner hint is the only warning.

## A broken overlay

When a Polaroid's image is gone (`photo-removed`), the image can't be made. The listing's issues
banner shows the block issue, worded as in the spec. The tile shows the block state. In the dialog:

- the layer row reads "Image removed · bottom right";
- the Polaroid's Image row shows **Choose…**;
- **Remove** deletes the Polaroid.

Choosing another image or removing the Polaroid, then saving, clears the issue.
