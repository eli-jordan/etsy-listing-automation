# Listing Templates

A listing template captures a listing's garment, colours, prices, pricing plan, gallery and the Etsy settings every listing shares (description body, renewal, section, shipping, variation images), but not its design, brief, title, tags or description lead, so new listings can start from it in a batch. The library lists templates as cards, and the editor changes one with the same tabs as the listing editor.

## Sub-features

- `ltemplate-create` creates a template from a listing.
- `ltemplate-edit` edits a template, autosaving only complete states.
- `ltemplate-clone` clones a template under a new name, with its assets.
- `ltemplate-delete` deletes a template from its editor or card.
- `ltemplate-start-batch` starts a batch from a card, by link or by dropping PNGs.

## How to get to it (user POV)

- Choose `Listing Templates` in the sidebar (`/listing-templates`).
- Choose `Create listing template` in a listing editor's actions (`/listing-templates/new?from_listing=<name>`).
- Choose the `Clone <name>` link on a card, or `Clone` in a template editor's head.

## Driving it with verify.py

Preconditions:

- A fresh launch with no templates.
- The steps below run as one journey, in order.

- **Create.** Open `/listings/take-a-hike-classic`, choose `Create listing template` (the URL becomes `/listing-templates/new?from_listing=take-a-hike-classic`), fill `Template name` with `heavyweight-tee` and press Enter. The URL becomes `/listing-templates/heavyweight-tee`. `listing-templates/heavyweight-tee/template.yaml` has the keys `garment_profile`, `colors`, `prices`, `etsy` and `media`, and no `design`, `brief` or `pricing_plan` (the seeded listing has inline prices and no plan).
- **Save chip.** The chip is a button reading `Saved a moment ago`. Click it (`get_by_role("button", name=re.compile("^Saved "))`): its card shows `listing-templates/heavyweight-tee/template.yaml`.
- **Edit.** Turn off switch `moss`. Wait for `moss` to leave the template's colours. Turning every colour off is never written; the page reads `Not saved — fix the highlighted field and it will be written`.
- **Library.** Click the breadcrumb (`.page-head__crumb` with text `Listing templates`; it is not a link). The heading `Listing templates` and meta `1 template` show, with `article.bc-card` for heavyweight-tee reading `<n> items · heavyweight-tee · Comfort Colors 1717 · <n> colours · Prices set per size · <n> gallery images · No batches yet · Drop PNGs or a ZIP here to start a batch · Start batch · Edit`.
- **Clone.** Choose the link `Clone heavyweight-tee`: the editor reads `Not saved — name this template to save it`. Name the clone and edit it. Only the clone's file changes.
- **Delete.** In the clone's editor, choose `Delete` in group `Actions`, then the dialog's `Delete`. Its folder is gone and the URL is `/listing-templates`.
- **Proof.** Snapshot the library and read back `template.yaml`.

## Gotchas

- The template keeps only the shared Etsy settings: `etsy.title`, `etsy.tags` and the description lead are dropped, along with `design` and `brief`.
- A template also drops image layers and canvas images. Made from a listing that has them, the editor warns `The layers on <n> images won’t be in this template. The listing keeps them.`, and the template's `media` lacks the canvas.
- A taken name shows `There is already a listing template called “<name>” — pick another name`.
- Clone copies the template's own assets, but a template made from the seed has none, so a run can't show that part; report it `verified-unreachable` unless a recipe adds an asset first.
- Autosave waits 800ms after the last edit and merges edits made during a save; poll the file rather than counting requests.
- Leaving with unsaved changes opens dialog `Leave without saving this listing template?` (`Cancel`, `Leave`).
- Dropping PNGs on a card (`Drop to stage 2 PNGs`) needs a drag with files, which only a journey can synthesise; the `Start batch` link is the plain entry point.
