# Design source

Above the editor's tabs, on every tab, the seller chooses where the design comes from. **One design file** prints one PNG (or separate light and dark PNGs) chosen with the design picker. **Designed per order** makes it a custom listing: each buyer's design is made per order, the Customisation and Buyer messages tabs appear, and a summary card stands in for the picker, linking to the Customisation tab.

## Sub-features

- `design-switch` switches between One design file and Designed per order, confirming before custom setup is set aside.
- `design-picker` changes the design, finds a design in the library, splits it into light and dark designs, or uploads a PNG.
- `design-summary` shows a custom listing's style, buyer questions and sample count, with a link to Customisation.
- `design-lock` keeps the design source fixed, either way, on a listing already on Printify.

## How to get to it (user POV)

- Open any listing: the design source sits above the tabs.
- Choose `+ New listing`, then pick a design (the first pick also names an unnamed draft).

## Driving it with verify.py

Preconditions:

- A fresh launch. `take-a-hike-classic` is stock, `take-a-hike` is custom with two questions and no samples.
- Run the steps below in this order, in one journey or one run: Find a design comes before the light and dark split.

- **Summary card.** Run `verify.py browser goto /listings/take-a-hike`. The card (`.design-source__summary`) reads `Style not set`, `2 buyer questions` and `No samples yet`, with the button `Edit in Customisation`. Choosing it opens the Customisation tab.
- **Back to stock.** On `take-a-hike`, choose radio `One design file`. The dialog `Print one design file instead?` says what stays with the listing (on a fresh launch the style and the 2 buyer questions; it also counts any samples, for example `The style, the 3 buyer questions and the 1 sample stay with the listing`). Choose `Cancel`: `kind: custom` stays. (`Use one design file` sets `kind: stock` and keeps the `custom:` block; prove that on `take-a-hike-classic` in the next step.)
- **To custom.** Run `verify.py browser goto /listings/take-a-hike-classic` and `verify.py browser click --role radio --name "Designed per order" --within radiogroup "Where the design comes from"`. `j.listing("take-a-hike-classic")["kind"]` becomes `custom`, with default `custom.proofs` nano-banana-2.1 and gpt-image-2. The picker gives way to the summary card, and the Customisation and Buyer messages tabs appear. Choose `One design file`, then `Use one design file`: `kind` is `stock` again and the `custom:` block stays.
- **Find a design.** On `take-a-hike-classic`, choose `Change design for all shirts`, then `Find a design…`. Dialog `Design for all shirts` opens with searchbox `Search your designs…`. Escape closes it.
- **Split.** Choose `Use different designs on light & dark shirts`. The slots `For light shirts` and `For dark shirts` appear, and `design` gets `on-light` and `on-dark` keys in place of `default`.
- **Proof.** Snapshot before and after each switch, and read back `kind` and `design` from `listing.yaml`.

## Gotchas

- `Find a design…` sits behind `Change design for all shirts`, and the dialog is named `Design for all shirts` only before the split; after it each slot has its own picker.
- Splitting drops `design.default`, so recipes that need the single design must run before it, or relaunch.
- Switching a custom listing with orders to stock leaves its orders in place. Use `take-a-hike-classic` for switch round trips, or relaunch.
- `design-lock` needs a `state.lock.json` with a Printify product id: deploy `take-a-hike-classic` in a real run first, then `Designed per order` is disabled (and on a deployed custom listing, `One design file`). A `--fake` run's lock has no product id, so there it is `verified-unreachable`.
- Changing the design arms AI Mode's automatic brief and SEO run. With the chain provider it finishes at once; a toast reads `AI Mode is writing a title, tags and a description from this design.`
- Uploading a PNG (`Upload a PNG…` or dropping on `.design-row--slot`) writes into `designs/`. Use a synthetic PNG, never a real design.
