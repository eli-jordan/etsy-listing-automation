# Design source

At the top of the Variants tab the seller chooses where the design comes from. **One design file** prints one PNG (or separate light and dark PNGs) chosen with the design picker. **Designed per order** makes it a custom listing: each buyer's design is made per order, and a summary card stands in for the picker, linking to the Customisation tab.

## Sub-features

- `design-switch` switches between One design file and Designed per order, confirming before custom setup is set aside.
- `design-picker` changes the design, splits it into light and dark designs, finds a design in the library or uploads a PNG.
- `design-summary` shows a custom listing's style, buyer questions and sample count, with a link to Customisation.
- `design-lock` refuses Designed per order on a listing already on Printify.

## How to get to it (user POV)

- Open a listing's Variants tab (the default tab).
- Choose `+ New listing`, then pick a design (the first pick also names an unnamed draft).

## Driving it with verify.py

Preconditions:

- A fresh launch. `take-a-hike-classic` is stock, `take-a-hike` is custom with two questions and no samples.

- **To custom.** Run `verify.py browser goto /listings/take-a-hike-classic` and `verify.py browser click --role radio --name "Designed per order" --within radiogroup "Where the design comes from"`. `j.listing("take-a-hike-classic")["kind"]` becomes `custom`, with default `custom.proofs` nano-banana-2.1 and gpt-image-2. The picker gives way to the summary card, and a Customisation tab appears.
- **Summary card.** On `take-a-hike`, the card (`.design-source__summary`) reads `Style not set`, `2 buyer questions` and `0 samples`, with the button `Edit in Customisation`. Choosing it opens the Customisation tab.
- **Back to stock.** On `take-a-hike`, choose radio `One design file`. The dialog `Print one design file instead?` names the buyer questions. `Cancel` keeps `kind: custom`. `Use one design file` sets `kind: stock` and keeps the `custom:` block.
- **Picker.** On `take-a-hike-classic`, choose `Use different designs on light & dark shirts`. The slots `For light shirts` and `For dark shirts` appear, and `design` gets `on-light` and `on-dark` keys.
- **Find a design.** Choose `Find a design…`. Dialog `Design for all shirts` opens with searchbox `Search your designs…`.
- **Proof.** Snapshot before and after each switch, and read back `kind` and `design` from `listing.yaml`.

## Gotchas

- Switching a custom listing with orders to stock leaves its orders in place. Use `take-a-hike-classic` for switch round trips, or relaunch.
- `design-lock` needs a `state.lock.json` with a Printify product id: deploy `take-a-hike-classic` in a real run first, then `Designed per order` is disabled. A `--fake` run's lock has no product id, so there it is `verified-unreachable`.
- Changing the design arms AI Mode's automatic brief and SEO run. With the chain provider it finishes at once; a toast reads `AI Mode is writing a title, tags and a description from this design.`
- Uploading a PNG (`Upload a PNG…` or dropping on `.design-row--slot`) writes into `designs/`. Use a synthetic PNG, never a real design.
