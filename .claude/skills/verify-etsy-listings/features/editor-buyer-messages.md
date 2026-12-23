# Buyer messages

On a custom listing the Buyer messages tab sets the text of the seven messages the app drafts for that listing's orders, from the photo request to the printing notice. Each message takes its text from the shop default, from another common-copy file written for that message, or from text written for this listing alone. The seller previews a message as the buyer would read it, filled from a sample order, and edits it with placeholder chips. The shop default is read-only here.

## Sub-features

- `messages-list` lists the seven messages in the order a buyer meets them, each with when it is drafted and where its text comes from.
- `messages-preview` shows a message as the buyer would read it, filled from a chosen sample order.
- `messages-default` shows the shop default read-only, with `Edit for this listing only`.
- `messages-own-text` edits text written for this listing, with placeholder chips, and goes back with `Use the shop default`.
- `messages-source` picks the message's text from the common-copy files written for that message.
- `messages-new-file` makes a new common-copy file from the current text with `New common-copy file from this text`.

## How to get to it (user POV)

- Open a custom listing and choose the `Buyer messages` tab (the `Buyer messages` section on phones, where the list comes first and a message is a tap away).

## Driving it with verify.py

Preconditions:

- A fresh launch: every `take-a-hike` message uses the shop default, and `listing.yaml` names none. In a `--fake` run the listing has no samples; a real run seeds sample `s1`.
- Run the steps in this order; `New common-copy file` comes last because it writes into `common-copy/`.

- **List.** Open `/listings/take-a-hike` and click `--css ".tabs .line-tab" --text "Buyer messages"`. `list "Buyer messages"` holds seven buttons: `Photo request`, `Proof`, `Revised proof`, `Revised proof, first extra`, `Extra revision price`, `Reminder` and `Printing notice`, each tagged `Shop default`. `Proof` is open.
- **Preview.** In radiogroup `View`, `Preview` is on; the pane reads `As the buyer would read it`. With no samples it reads `This listing has no samples yet, so each placeholder shows its name.`; with samples, radiogroup `Sample order` picks the sample that fills it. Viewing writes nothing to `common-copy/` or `listing.yaml`.
- **Shop default.** Choose radio `Edit`. A note reads `Proof is the shop default, so it can't be edited here. Advanced users can edit common-copy/buyer_messages/default-proof.md in the workspace.`, with `Edit for this listing only`. The textarea `Proof text` is read-only, there are no placeholder chips, and the preview beside it is labelled `Preview`.
- **Picker.** Open the source button (named after `common-copy/buyer_messages/default-proof.md`). Listbox `Message text sources` offers only files written for the Proof message, each with its summary and the default tagged `Shop default` (no usage counts), plus `Written for this listing`, the other route to own text; searchbox `Search common copy` filters it.
- **Edit for this listing only.** Choose `Edit for this listing only`. `Proof text` becomes editable, the list tags Proof `This listing`, and `custom.messages.proof.text` appears in `listing.yaml`. The foot reads `Saved with this listing`.
- **Placeholder chips.** In group `Insert a placeholder`, the `Order` chips (`Buyer's first name`, `Pet's name`, `Product`, `Colour`, `Size`, `Revisions left`, `Reply time`, `Extra revision price`, `Photo problem`, `Shop name`) and `This listing's questions` chips (`Name on shirt`) insert `{key}` at the caret. Choose one: `custom.messages.proof.text` gains the placeholder, and the status reads `Saved`.
- **Use the shop default.** Choose `Use the shop default`. `custom.messages.proof` leaves `listing.yaml`, the source button names `default-proof.md` again, the view stays in Edit and the shop-default note returns.
- **New common-copy file.** Open the source button and choose `New common-copy file from this text`. `common-copy/buyer_messages/proof-2.md` is written with front matter `title: Proof 2` and `targets` `buyer-message` and `proof`; `custom.messages.proof.ref` names it, and the view switches to Edit.
- **Proof.** Snapshot the list and the detail before and after each step, and read back `custom.messages` in `listing.yaml` and the new file.

## Gotchas

- A stock listing has no Buyer messages tab; [Design source](./editor-design.md) adds it with `Designed per order`.
- Tabs are `role=tab` buttons (class `line-tab`) whose names can carry an issue-count badge, so click them by CSS and text rather than exact name, as [editor head](./editor-head.md) shows.
- The shop-default note and `Edit for this listing only` show only in the `Edit` view (radio `Edit` in radiogroup `View`), not in Preview.
- A shop-default file that differs from its packaged default shows an `Edited` pill.
- A list button's name starts with its step number and carries its when-text and source tag (`2 Proof You send the first proof Shop default`), and `Proof` also matches the revised proofs: match with a regex such as `^2 Proof`.
- Edits to a file used by other custom listings show a note, `<n> custom listings use <file>. Editing it changes their messages too.`, with `Edit for this listing only`. The seed has one custom listing, so it never shows there.
- Own text saves when the textarea loses focus (`Saves when you leave the text`, then `Saved`). Assert `listing.yaml`, not the status.
- A placeholder the app doesn't know is refused with an alert naming it, for example `unknown placeholder {pet_colour}`.
- `New common-copy file from this text` picks the first free number from 2, so a second run of it writes `proof-3.md`. Relaunch to repeat the step.
