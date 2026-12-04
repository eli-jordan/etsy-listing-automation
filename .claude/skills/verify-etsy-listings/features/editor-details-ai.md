# Listing Details and AI Mode

The Listing Details tab holds what Etsy shows: brief, title, tags, description (a lead plus one body, written inline or taken from one common-copy file) and shop section. AI Mode drafts a title, tags and description lead from the design and brief. The seller accepts or rejects each suggestion, and a panel shows similar Etsy listings for reference.

## Sub-features

- `details-fields` edits the brief, title, tags, description lead and description body, saving to `listing.yaml`.
- `details-body-source` picks the description body: `Write inline body` or one common-copy file.
- `details-section` picks or names the Etsy shop section.
- `details-ai-run` runs AI Mode and shows title, tag and lead suggestions without changing the listing.
- `details-ai-accept` accepts a title, the best 13 tags or a lead, or rejects them.
- `details-similar` shows similar Etsy listings and their phrases.
- `details-ai-custom-gate` keeps AI Mode off on a custom listing until it has a sample or style reference.

## How to get to it (user POV)

- Open a listing and choose the `Listing Details` tab (`Details` on phones).

## Driving it with verify.py

Preconditions:

- A fresh launch: prompts are seeded and the chain provider is ready. `take-a-hike-classic` has an empty title and tags and a brief. In a `--fake` run `take-a-hike` has no sample or style reference; a real run seeds it sample `s1`.

- **Title.** Open `/listings/take-a-hike-classic`, click `--css ".tabs .seg-opt" --text "Listing Details"`, run `verify.py browser fill --label Title --fill "Take a Hike Retro Tee"` and `verify.py browser press Tab`. Wait for `etsy.title` in `listing.yaml`.
- **Tag.** Fill `Tags` (`#details-tag-draft`) with a tag and press Enter; it joins `etsy.tags`.
- **Body source.** Open the `Description Body` picker. Its list (`Description body sources`) offers `Write inline body`; with the seed's empty `common-copy/` it reads `No matching common copy`. Options carry no usage notes.
- **AI run.** Run `verify.py browser click --role button --name "AI Mode"`. The regions `title AI suggestions`, `tag AI suggestions` and `description lead AI suggestions` appear, and `listing.yaml` is unchanged.
- **Accept tags.** In `tag AI suggestions`, choose `Accept best 13`: `etsy.tags` has 13 entries.
- **Accept title.** Pick a title option: the `Title` field and `etsy.title` change.
- **Reject lead.** In the lead drawer, `Reject all` leaves `etsy.description.lead` as it was.
- **Similar listings.** `complementary "Similar Etsy Listings"` lists real Etsy market listings in a real run, and the fake market's three listings in a `--fake` run.
- **Custom gate.** In a `--fake` run, on `take-a-hike` (no samples, no style), an `.is-missing` item reads `A sample or style reference` and `AI Mode` is disabled. In a real run the seeded sample satisfies the gate.
- **Proof.** Snapshot the drawers, screenshot before and after accepting, and read back `etsy`.

## Gotchas

- In a real run the suggestions come from the signed-in Codex, Claude or Grok CLIs (the seller's AI plans, not money), and the proposal lands in the run's `.cache/proposals/`; `journeys/real_ai_mode.py` runs it on the custom listing, whose seeded sample satisfies the custom gate. In a `--fake` run they come from `ChainProvider`, a canned double. The app does not record which provider answered.
- The fields have labels (`Brief`, `Title`, `Tags`, `Description Lead`, `Description Body`), so `--label` works; the ids `#details-title`, `#details-tag-draft`, `#details-description-lead` and `#details-brief` work too.
- The body picker lists only loose files in `common-copy/` that fit a description body. The seed has none, so picking a file needs one copied in first; say so.
- `.is-missing` matches more than one element; filter by its text.
- `Section` is a select with `Create new section…` in a real run (the real shop's sections; creating one makes a real shop section, which cleanup does not remove, so only create one when the check needs it). In a `--fake` run it is a text input, since there is no Etsy shop id.
- AI Mode's state lives with the editor, not the tab, so it survives tab switches. A custom listing re-checks readiness each time Details opens, so switch tabs after adding a sample.
