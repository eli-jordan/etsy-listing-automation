# Layer editor interactions and mockup reference

Status: agreed with the seller on 2026-12-13. This document covers behaviour a screenshot can't
explain and says which prototype code to copy. The [spec](spec.md) owns what the feature does; if the
two disagree, the spec wins and this document gets corrected.

## The prototype

The mockup is a working prototype, not a marver board. It runs the real editor inside a mock of the
app's shell (sidebar, listing page, Images tab, dialogs) so the flows can be clicked end to end.

- Branch `spike/overlay-editor` on origin, folder `spikes/overlay-editor/`. It is throwaway and never
  merges.
- Its README is the detailed behaviour reference: *References*, *Listing fields*, *Presets and
  instances*, *Shape tool*, *Groups*, *App-frame mockup* and *Node backend comparison*.

To run it (Windows, from a checkout of the branch):

```sh
cd spikes/overlay-editor
npm install
env -u ETSY_LISTINGS_ROOT uv run python scripts/make_fixture.py   # reads the sim workspace (read only), writes public/fixture/
npm run dev                                                       # http://localhost:8203
```

The fixture script reads `C:\Users\Admin\naturally-inked-studio-workspace-sim`. Never point it at the
live workspace. The editor saves its state to `spikes/overlay-editor/cache/project.json`; delete that
file to start again from the seeds.

Screenshots of every screen are in [screens/](screens/), taken at 1440 × 900:

| File | Shows |
|---|---|
| `01-images-tab.jpg` | The listing's Images tab: tiles with layer-count badges and Edit |
| `02-image-editor.jpg` | The image editor, nothing selected: top bar with sample, listing fields, layers |
| `03-component-copy-selected.jpg` | A Round badge copy selected: its values, with Default tags and `{}` |
| `04-text-selected.jpg` | A text selected: content with a reference chip, font, style, effects |
| `05-add-component.jpg` | The Add component library (L) |
| `06-image-flyout.jpg` | An image value's flyout: This listing, Common media (with Upload), Stickers |
| `07-graphic-components-page.jpg` | The Graphic components page |
| `08-component-editor-variables.jpg` | The component editor: variables with typed defaults |
| `09-component-editor-layers.jpg` | The component editor: the Layers section |
| `10-layer-menu.jpg` | A hidden layer, and the layer menu with Delete |

## What to copy and what not to

- **Copy the logic** (port it to TypeScript in `src/ui`, keeping behaviour):
  - `src/core/refs.js`: reference syntax, labels, scopes, the picker catalogue, evaluation and issues;
  - `src/core/model.js`: element kinds, the `ATTRS` schema, kinds and defaults, shapes;
  - `src/core/resolve.js`: resolving components, variables and references into concrete elements;
  - `src/core/describe.js` and `src/core/build.js`: the one description both renderers build Konva
    from, including `finish()` and `sizedSvg`;
  - `src/core/seeds.js`: the seed components (the migration writes them as YAML);
  - `src/app/actions.js`: the edit operations (detach, delete component, resize component, rename and
    remove variable or field, group, reorder…), as pure functions over the document.
- **Copy the UI**, preserving its editor palette, typography, spacing and corner treatment while
  integrating the app's behavioral/accessibility primitives: `src/app/Panel.jsx` (panels,
  sections, variable and field cards, layers list), `src/app/RefInput.jsx` (chip input and `{}`
  picker), `src/app/FontPicker.jsx`, `src/app/controls.jsx` (collapsible `Section`, `Menu`),
  `src/app/Canvas.jsx` and `src/app/SpecNode.jsx` (the Konva stage, handles, in-place text), the dock in
  `src/app/App.jsx`.
- **Don't copy:**
  - `src/shell/*`: it's a mock of the real app. Use the real `ListingEditorPage`, `ImagesTab`,
    `MediaReel`, wide dialog, sidebar and page components (technical-design.md, *Editor UI*).
  - `src/app/store.js` persistence (localStorage plus one `project.json`): the real editor loads and
    saves through the API, per file (technical-design.md, *API*).
  - `src/core/migrate.js`: prototype-only document versions.
  - `server/fonts-cache.mjs`: the real font cache is the app's (technical-design.md, *Fonts*).
  - The fixture data, `public/mock/` and the made-up second sample "Tabby".

User amendment, 2026-12-14: the editor chrome must match `src/app/editor.css` and screens
02–06/10, superseding the earlier permission to restyle it to the app. Its canvas is neutral
grey, floating islands are white, active states blue, and controls use a loaded Inter face
at the prototype's sizes and weights. The prototype's `src/shell/shell.css` intentionally
keeps the surrounding Organic shell and title/Sample bar warm; preserve that boundary.
Scope shared editor tokens and appearance to the editor root and any portaled editor
popovers, so unrelated app screens keep their theme. Artwork fonts, rendering and hashes
are independent of the chrome font.

## Opening the editors

- **Images tab** (`01`): each mockup tile shows a layer-count badge when it has layers and an amber
  badge when it has issues. Hovering a tile shows **Edit**; the preview pane has **Edit image**. Both
  open the image editor. **Edit replaces today's sample picker on the tile**: the sample is now chosen
  in the editor's top bar. Plain file entries have no Edit.
- **Image editor** (`02`): a wide dialog over the listing page. Top bar, left to right: listing title,
  then `name · template · colour`, then Saving… / Saved; on the right a shirt-colour dot, the Sample
  select (custom listings only; stock listings show "Prints the listing design"), full screen and
  close. Full screen is remembered in the browser. Close returns to the Images tab. The left strip
  lists the gallery's mockup images; picking one switches the editor to it and replaces the URL
  (no new history entry). Opening puts the focus on the dialog itself, and closing puts it back on the
  image's **Edit** button.
- **A mockup photo that fails to load** says "Couldn’t load the mockup photo." over the canvas, with
  **Try again**. While a new photo loads (another sample, another colour), and if it fails, the last one
  stays up.
- **Layers that can't be drawn** leave the plain mockup in their place everywhere the gallery shows the
  image. The tile says "Layers failed to render"; the large preview, on desktop and phone, says "The
  layers failed to render. This is the plain mockup." A change to the image tries again.
- **Graphic components page** (`07`): a card grid like Listing Templates. Each card: a thumbnail drawn
  by the shared renderer, the name, "N variables · Used on N images", **Edit**, and a trash button.
  The head has **New component**.
- **Component editor** (`08`, `09`): the same dialog. Top bar: "Graphic components / <name>", Saved,
  "Preview on: listing · image ▾", full screen, close. Close returns where it was opened from (the
  page, or the image with the copy still selected). "Preview on" opens like the font picker: a search
  over the listings' names, any words in any order, and under it the chosen listing's images.

## The side panel

One panel at the top right, 352 px wide, shows what fits the selection. Section headings open and
close; closed sections are remembered in the browser. Panel headers have a title only, no subtitle.

| Selection | Panel |
|---|---|
| Nothing (image editor) | Listing fields, then Layers |
| Nothing (component editor) | Name, Size (W × H), Variables, then Layers |
| A component copy (`03`) | Values (one card per variable, with its kind's icon, a reset arrow beside "Default" and `{}`; then "To share a value across images, point it at a listing field."), Component (Edit component, Detach…), Layout (X, Y, width, height, scale and rotation; width, height and scale are one value, since a copy keeps its shape), Arrange |
| An element (`04`) | Its settings by section (Text, Style, Layout, Effects…), every setting with `{}` |
| Several, or a group | Group / Ungroup, align, delete |
| A tool with nothing selected | Its library: Text styles, Image, Stickers, Add component (`05`) |

- **Layers list:** top first; group rows with members indented; the locked mockup row last. Each row:
  icon, name, a "Linked" chip on copies, then show / hide, lock and **…**. The name shows references by
  label ("Bottom line" for `{var.bottom}`, "Tagline" for `{listing.field.tagline}`), never raw
  braces. The buttons appear on hover, on the selected row, and always on a hidden or locked row.
  Right-click or … opens a menu titled with the layer's name, with **Lock** / **Unlock** and
  **Delete**. A group's buttons act on all its members. A row whose
  visibility is bound to a variable shows a variable marker (tooltip "Shown when {var.x} is on")
  instead of the button. Clicking a row selects it.
- **Hidden layers** are greyed in the list and not drawn on the canvas, in thumbnails or in renders.
- **Image values** (`06`) are one row (thumbnail, name, chevron). It opens a flyout fixed to the window,
  below the row when it fits, otherwise above, with groups This listing (sample photos, proofs, the
  design), Common media (with Upload), My stickers (with Upload SVG or PNG) and Stickers. Each choice shows its whole picture, uncropped,
  and one too light to see on its tile gets a dark tile.
  Picking closes it. Common media's Upload offers PNG and JPEG files, the pictures the server takes.
  The Sticker tool's library has the same two sticker groups, and adds an upload to the image.
- **Font values** use the font picker: a searchable list of Google fonts, each in its own face,
  featured first. The list is fixed to the window (below the button when it fits, else above) so the
  panel can't clip it, and it closes if the panel scrolls.
- **Kinds** have a coloured icon each (Text, Number, Colour, Image, Font, Show / hide), shown
  wherever a value's kind is. **+ Add** beside Listing fields or Variables opens a floating "New field"
  or "New variable" menu of them, with plain grey icons, which moves nothing in the panel. Arrows and
  Enter pick, then the new one's name is selected, ready to type; Escape closes only the menu. On a
  phone the menu is a sheet and the name isn't selected, as its keyboard would cover the editor.

## References in values

- Typing `{` opens the autocomplete: friendly label, then the muted path, filtered as you type; arrows
  and Enter pick. Escape closes the list and takes back the `{`, leaving the editor open. A picked
  reference is a chip; Backspace deletes it whole; hovering shows its value on this image. A chip
  carries its value's kind icon, or the colour itself for a colour, and sits on the text's line without
  making the box taller. The list shortens long values. A text field shows "Shows … on this image"
  below it.
- The `{}` button on a non-text setting swaps the control for a reference chip; the chip's × goes back
  to a literal. It offers only references of a fitting kind (a colour setting offers colour
  references).
- **Problems:** a missing value shows an amber chip and an issue box in the panel; an error (cycle,
  unknown, out of scope) shows red. The tile badge, the listing's issues banner ("N to fix before
  deploying", with a link to the image) and a blocked reviewed apply follow. The listing header's
  **Deploy changes** opens the review so the seller can inspect the problems. Its Apply action stays
  disabled when the listing's problems leave nothing runnable; missing values and reference errors
  both prevent deployment.

## Canvas

- The bottom dock: V select, T text, I image, S sticker, R shape (opens a shape flyout above the dock),
  L add component. Undo, redo, duplicate and delete float above the dock. Zoom controls at bottom left.
- Click places a text or shape at a default size; drag places a shape in the dragged box.
- Click selects (a whole group); double-click selects one member, and again edits a text in place.
  Marquee selects, wherever the pointer is let go. Handles move, rotate and resize; resizing a curved
  text scales its letters and its width together. Space-drag pans.
- A layer whose rotation is a reference has no rotate handle, and one whose position or size is a
  reference has no resize handles: the panel changes those.
- **A locked layer** lets every click, drag and marquee through to what is under it; clicking a
  group selects only its unlocked members. Selected in the list, it shows its outline without
  handles. What each action does with it:

  | Action | A locked layer |
  |---|---|
  | Drag, resize, turn, arrow keys | stays, while the unlocked layers selected with it move |
  | Delete, by key, button or menu | stays; the button is off when everything selected is locked |
  | Align | stays, and the others line up with it |
  | Settings in the panel, show / hide, order, group, ungroup, detach | changes as usual: the seller picked it in the list on purpose. Parts of a detached locked copy stay locked |
  | Copy, paste, duplicate | the new layer is unlocked, so it can be moved |

  Locking is one undo step.
- A layer added from a library lands in the middle of what is on screen.
- A layer dragged on its own snaps to the picture's edges and middle and to the middles of the other
  layers, and a turned one to every 45°. Holding Ctrl (Cmd on a Mac) while dragging or turning switches
  that off. Alt isn't used for it, since Alt resizes from the middle.
- Arrow keys move the selection by 1 image pixel, Shift with an arrow by 10, without snapping. Presses
  that follow one another are one undo step. An axis that follows a reference stays. In a text box, a
  slider or an open list the arrows do what they do there.
- Keyboard: Delete, arrows, Ctrl C / V / D, Ctrl Z / Shift Z, Ctrl G / Shift G, Escape deselects. They work
  after a slider, switch or colour well too; only a box being typed in keeps its own. Space presses a
  focused control and pans from anywhere else.

## Phone

There is no separate phone editor: the listing editor re-stacks for phone (`ListingEditorPage`,
`useIsPhone`) and the Images tab has phone branches (`ImagesTab`, `PhoneSheet`). Each gallery image
shows as rendered, with its layers. An image with layers gets a **Values** button that opens a
`PhoneSheet` listing the listing fields that image uses and each component copy's variables, with the same typed
controls (text, number, colour swatches, image picker, font list, toggle) but no `{}` binding: a value
that contains a reference shows its chips read-only with "Change on desktop". Saving re-renders the
preview. On a custom listing every image has the button, and the sheet starts with **Sample**. The font
and image pickers open as sheets of their own. Closing saves; if that fails, the sheet comes back and
says why.

## Saving

Autosave, debounced, like the rest of the listing editor; the top bar shows Saving… then Saved, and a
failed save shows the app's usual error with Retry. The bar stays one line high: the image's name is
shortened first, then the title, so the error can be read in full. Leaving an editor (Close, Escape,
another image in the strip, Back) saves first; when that fails or conflicts, the first try stays put
with the reason and "Leave again to discard them", and a second one discards. Component edits
apply to the library as they're made (the component editor shows Saved too).

Undo history lasts while the dialog is open, one per image: switching image and back keeps it, and
copied layers paste on any image. On another image they land exactly where they were copied, so a card
keeps its place across the gallery; on the image they came from, and each time they are pasted again,
they land 48 px further right and down. Duplicate does the same. A history is dropped when that image's layers changed elsewhere or
its last edits weren't saved, and a field rename can't be undone once the image has been switched.
Changes to one setting join into one undo step only while they follow within a second of each other.
Closing a text box or a setting without a change saves nothing.

When the listing's gallery changed elsewhere (another window, or a file edit), a change to it isn't
saved over that: the page and the editor say "This listing’s images changed somewhere else, so your
change to them wasn’t saved. Load the saved images, then make it again. Everything else you type is
still saved." with **Load saved images**. On the page the notice stays in view while it scrolls.
