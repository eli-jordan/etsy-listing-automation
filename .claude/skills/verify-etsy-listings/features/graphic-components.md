# Graphic components

Graphic components are reusable pieces for listing images, such as a badge, a caption or a frame. The seller builds one in the component editor from elements and variables, then adds it to any listing image from the image editor. Each copy stays linked, with its own values for the variables: change the component and every image follows. Deleting a component turns its copies into plain elements, so the images look the same.

## Sub-features

- `components-library` lists the components, each with its variable count and how many images use it.
- `components-editor` creates and edits a component: its name, variables, elements, and references from an element to a variable.
- `components-use` adds a component to a listing image from the image editor, with the copy's own variable values.
- `components-delete` deletes a component, turning its copies on images into plain elements.

## How to get to it (user POV)

- Choose `Graphic components` in the sidebar (`/graphic-components`, tab title `Graphic components · Listings`).
- On a component's card, choose `Edit` or the thumbnail link `Open <name>` (`/graphic-components/<id>`).
- In a listing's image editor, choose `Add component (L)` in the dock; on a selected copy, link `Edit component` opens the component editor.

## Driving it with verify.py

Preconditions:

- A fresh launch: no `graphic-components/` files, and `take-a-hike-classic`'s gallery has `flat-lay-01 · ivory` (entry id `flat-lay-01-ivory`).
- The steps below run as one journey, in this order.

- **Library.** `j.goto("/graphic-components")`. Heading `Graphic components`, meta `0 components`, button `New component`, and the empty state `No graphic components yet` / `Create one to reuse a badge, a caption or a frame on your listing images.`
- **New.** Choose `New component`. `graphic-components/new-component-1.yaml` is created and the URL becomes `/graphic-components/new-component-1` with dialog `Component editor`.
- **Name and variable.** Fill `Component name` with `Pet greeting`. Choose `+ Add`, then menuitem `Text`: a variable appears; fill textbox `Text 1 default` with `Hello pets`.
- **Element.** Choose `Text (T)` and press Ctrl+Enter in textbox `Canvas text` to finish the text. The YAML holds `name: Pet greeting`, `size`, `variables.variable_1` (`label: Text 1`, `kind: text`, `default: Hello pets`) and the text element in `elements`.
- **Reference.** With the text selected, choose `Use a reference for Content`, then option `Text 1`, then `Deselect layer`: the element's `text` becomes `Your text{var.variable_1}`.
- **Card.** Choose `Close`. The library shows `article "Pet greeting"` reading `1 variable · Not used yet · Edit`.
- **Use on an image.** `j.goto("/listings/take-a-hike-classic/images/flat-lay-01-ivory")`. In dialog `Image editor`, wait for `.layer-canvas[data-ready='true']`, choose `Add component (L)`, then `Add Pet greeting`. `listings/take-a-hike-classic/layers/flat-lay-01-ivory.yaml` gains a layer with `type: component` and `component: new-component-1`. With a reference set, textbox `Text 1` gives the copy its own value (`values: {variable_1: …}` on the layer). Back on `/graphic-components` the card reads `Used on 1 image`.
- **Delete.** Choose `Delete Pet greeting` on the card. Dialog `Delete Pet greeting?` reads `It’s used on 1 image. Those copies become plain elements, so the images look the same but no longer follow the component.` (an unused one reads `It isn’t used on any image yet.`). Choose `Delete`: the empty state returns, the component file is gone, and the image's layer file holds plain elements (`type: text` with a `groupId`) in place of the component layer.
- **Proof.** Screenshot the editor, the library before and after use, and the empty library after delete; read back the component YAML and the image's layer file at each step.

## Gotchas

- A `--fake` run has no layers renderer, so the card thumbnails, the editor canvas and the image may not draw the component. The YAML files are the proof.
- The handles match `tests/browser/test_graphic_components_browser.py`. The live run on 2026-12-20 drove every step but the reference, which comes from that test.
- `cli setup` ([cli](./cli.md)) adds the Polaroid component (`graphic-components/polaroid.yaml`), so after it the library is not empty and `New component` makes `new-component-1` beside it.
- A component file changed on disk while the editor is open is never overwritten: the editor offers `Use theirs`.
- Not yet driven: the component editor's `Preview on: <listing> · <image>` picker, and the phone layout. On a phone the bar's `More` menu has no Graphic components entry, so the page is reached only by its URL.
