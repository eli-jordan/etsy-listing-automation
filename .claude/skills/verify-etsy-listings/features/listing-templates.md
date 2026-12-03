# Listing Templates

A listing template captures a listing's garment, colours, gallery and copy (without its design or brief), so new listings can start from it in a batch. The library lists templates as cards, and the editor changes one with the same tabs as the listing editor.

## Sub-features

- `ltemplate-create` creates a template from a listing.
- `ltemplate-edit` edits a template, autosaving only complete states.
- `ltemplate-clone` clones a template under a new name, with its assets.
- `ltemplate-delete` deletes a template from its editor or card.
- `ltemplate-start-batch` starts a batch from a card, by link or by dropping PNGs.

## How to get to it (user POV)

- Choose `Listing Templates` in the sidebar (`/listing-templates`).
- Choose `Create listing template` in a listing editor's actions (`/listing-templates/new?from_listing=<name>`).
- Choose `Clone <name>` on a card.

## Driving it with verify.py

Preconditions:

- A fresh launch with no templates.

- **Create.** Open `/listings/take-a-hike-classic`, choose `Create listing template`, fill `Template name` with `heavyweight-tee` and press Enter. `listing-templates/heavyweight-tee/template.yaml` exists with no `design` or `brief`. The save chip reads `Saved` and names that file.
- **Edit.** Turn off switch `moss`. Wait for `moss` to leave the template's colours. Turning every colour off is never written; the page reads `Not saved — fix the highlighted field and it will be written`.
- **Library.** Run `verify.py browser goto /listing-templates`. The heading `Listing templates` and meta `1 template` show, with `article.bc-card` for heavyweight-tee.
- **Clone.** Choose `Clone heavyweight-tee`, name the clone and edit it. Only the clone's file changes.
- **Delete.** In the clone's editor, choose `Delete` in group `Actions`, then the dialog's `Delete`. Its folder is gone.
- **Proof.** Snapshot the library and read back `template.yaml`.

## Gotchas

- Autosave waits 800ms after the last edit and merges edits made during a save; poll the file rather than counting requests.
- Leaving with unsaved changes opens dialog `Leave without saving this listing template?` (`Cancel`, `Leave`).
- Dropping PNGs on a card (`Drop to stage 2 PNGs`) needs a drag with files, which only a journey can synthesise; `Start batch` is the plain entry point.
