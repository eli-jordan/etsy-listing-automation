# Listing Details and AI Mode

The Listing Details tab holds what Etsy shows: brief, title, tags, description (a lead plus shared body sections) and shop section. AI Mode drafts a title, tags and description lead from the design and brief. The seller accepts or rejects each suggestion, and a panel shows similar Etsy listings for reference.

## Sub-features

- `details-fields` edits the brief, title, tags, description lead and body sources, saving to `listing.yaml`.
- `details-section` picks or names the Etsy shop section.
- `details-ai-run` runs AI Mode and shows title, tag and lead suggestions without changing the listing.
- `details-ai-accept` accepts a title, the best 13 tags or a lead, or rejects them.
- `details-similar` shows similar Etsy listings and their phrases.
- `details-ai-custom-gate` keeps AI Mode off on a custom listing until it has a sample or style reference.

## How to get to it (user POV)

- Open a listing and choose the `Listing Details` tab (`Details` on phones).

## Driving it with verify.py

Preconditions:

- A fresh launch: prompts are seeded and the chain provider is ready. `take-a-hike-classic` has an empty title and tags and a brief.

- **Fields.** Open `/listings/take-a-hike-classic`, click `--css ".tabs .seg-opt" --text "Listing Details"`, fill `#details-title` (a journey: `j.page.locator("#details-title").fill("Take a Hike Retro Tee")`), then blur. Wait for `etsy.title` in `listing.yaml`. Type a tag in `#details-tag-draft` and press Enter; it joins `etsy.tags`.
- **AI run.** Run `verify.py browser click --role button --name "AI Mode"`. The regions `title AI suggestions`, `tag AI suggestions` and `description lead AI suggestions` appear, and `listing.yaml` is unchanged.
- **Accept.** In `tag AI suggestions`, choose `Accept best 13`: `etsy.tags` has 13 entries. Pick a title option: `#details-title` and `etsy.title` change. In the lead drawer, `Reject all` leaves `etsy.description.lead` as it was.
- **Similar listings.** `complementary "Similar Etsy Listings"` lists real Etsy market listings in a real run, and the fake market's three listings in a `--fake` run.
- **Custom gate.** On `take-a-hike` (no samples, no style), `.is-missing` reads `A sample or style reference` and `AI Mode` is disabled.
- **Proof.** Snapshot the drawers, screenshot before and after accepting, and read back `etsy`.

## Gotchas

- In a real run the suggestions come from the signed-in Codex, Claude or Grok CLIs (the seller's AI plans, not money), and the proposal lands in the run's `.cache/proposals/`; `journeys/real_ai_mode.py` runs it on the custom listing, whose seeded sample satisfies the custom gate. In a `--fake` run they come from `ChainProvider`, a canned double. The app does not record which provider answered.
- The fields have no accessible names in the tests' handles; use the ids `#details-title`, `#details-tag-draft`, `#details-description-lead`, `#details-brief`.
- `Section` is a select with `Create new section…` in a real run (the real shop's sections; creating one makes a real shop section, which cleanup does not remove, so only create one when the check needs it). In a `--fake` run it is a text input, since there is no Etsy shop id.
- AI state mounts only once the tab has been opened. A custom listing re-checks readiness each time Details opens, so switch tabs after adding a sample.
