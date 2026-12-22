# Design source

Above the editor's tabs, on every tab, the seller chooses where the design comes from. **One design file** prints one PNG (or separate light and dark PNGs) chosen with the design picker. **Designed per order** makes it a custom listing: each buyer's design is made per order, the Customisation and Buyer messages tabs appear, and a summary card stands in for the picker, linking to the Customisation tab.

## Sub-features

- `design-switch` switches between One design file and Designed per order, confirming before custom setup is set aside.
- `design-picker` changes the design, finds a design in the library, splits it into light and dark designs and links them back, or uploads a PNG.
- `design-summary` shows a custom listing's style, buyer questions and sample count, with a link to Customisation.
- `design-lock` keeps the design source fixed, either way, on a listing already on Printify.

## How to get to it (user POV)

- Open any listing: the design source sits above the tabs.
- Choose `+ New listing`, then pick a design (the first pick also names an unnamed draft).

## Driving it with verify.py

Preconditions:

- A fresh launch. `take-a-hike-classic` is stock; `take-a-hike` is custom with a brief, two questions and no style image. A `--fake` run has no samples; a real run seeds sample `s1` "Biscuit", so there the card reads `1 sample` where the steps below say `No samples yet`, and the back-to-stock dialog also lists the sample.
- Run the steps below in this order, in one journey or one run: Find a design comes before the light and dark split.

- **Summary card.** Run `verify.py browser goto /listings/take-a-hike`. The card (`.design-source__summary`) reads `Style not set`, `2 buyer questions` and `No samples yet`, with the button `Edit in Customisation`. Choosing it opens the Customisation tab.
- **Back to stock.** On `take-a-hike`, choose radio `One design file`. The dialog `Print one design file instead?` says what stays with the listing: the style (the brief counts, even with no style image), the 2 buyer questions and, in a real run, the 1 sample. Choose `Cancel`: `kind: custom` stays. (`Use one design file` sets `kind: stock` and keeps the `custom:` block.)
- **To custom.** Run `verify.py browser goto /listings/take-a-hike-classic` and `verify.py browser click --role radio --name "Designed per order" --within radiogroup "Where the design comes from"`. `j.listing("take-a-hike-classic")["kind"]` becomes `custom`, with default `custom.proofs` nano-banana-2.1 and gpt-image-2. The picker gives way to the summary card, reading `Style not set`, `No buyer questions` and `No samples yet` with the button `Set up in Customisation`, and the Customisation and Buyer messages tabs appear. Choose `One design file`: with nothing set up no dialog shows, and `kind` is `stock` again at once.
- **Find a design.** On `take-a-hike-classic`, choose `Change design for all shirts`, then `Find a design…`. Dialog `Design for all shirts` opens with textbox `Search your designs…` (a plain text input, so `--role searchbox` misses it). Escape closes it.
- **Split.** Choose `Use different designs on light & dark shirts`. The slots `For light shirts` and `For dark shirts` appear, both starting with the current design, and `design` gets `on-light` and `on-dark` keys in place of `default`. Each slot's button reads `Change design for light shirts` or `Change design for dark shirts` (`Choose design for …` when empty) and opens dialog `Design for light shirts` or `Design for dark shirts`.
- **Link back.** Choose `Use one design for all shirts`. With both slots on the same design it links back at once; if they differ, dialog `Which design should every shirt print?` asks for one (`Use one design` stays disabled until a radio is chosen).
- **Proof.** Snapshot before and after each switch, and read back `kind` and `design` from `listing.yaml`.

## Gotchas

- `Find a design…` sits behind `Change design for all shirts`, and the dialog is named `Design for all shirts` only before the split; after it each slot has its own picker.
- Splitting drops `design.default`, so recipes that need the single design must run before it, link back, or relaunch.
- The `Print one design file instead?` dialog shows only when the custom setup has something to keep (a style or brief, a question or a sample). A fresh switch to Designed per order and straight back shows none.
- Switching a custom listing with orders to stock leaves its orders in place. Use `take-a-hike-classic` for switch round trips, or relaunch.
- `design-lock` needs a `state.lock.json` with a Printify product id: deploy `take-a-hike-classic` in a real run first, then `Designed per order` is disabled with the tooltip `Deployed with one design file, so it stays one…` (and on a deployed custom listing, `One design file`, with `Deployed as designed per order, so it stays that way…`). A `--fake` run's lock has no product id, so there it is `verified-unreachable`.
- Changing the design arms AI Mode's automatic brief and SEO run. With the chain provider it finishes at once; a toast reads `AI Mode is writing a title, tags and a description from this design.`
- Uploading a PNG (`Upload a PNG…` or dropping on `.design-row--slot`) writes into `designs/`. Use a synthetic PNG, never a real design.
