---
name: custom-order-design
description: Design work on a custom order, or on a custom listing's samples, as one design run the app started (photo-check, generate, edit, classify, samples or print-file). Use when a brief names this skill or a design run id (<receipt>-<n>), or the seller wants to work on a custom order's design with an agent.
---

# Custom order design

A design run is one job on one order. The app wrote the brief, which names the job and the run id, and it gives the order's facts through `etsy-listings design context`. Your work reaches the app in two ways only: the `etsy-listings design …` commands, and the JSON you answer with at the end. You read the order folder and the listing folder freely. The seller and the app own everything else: messages to the buyer, the order's status and Printify. When the seller, in this thread, asks for something those commands can't do, say so and leave it to them.

The same skill runs headless, started by the app, and interactively when the seller opens the run's T3 thread. Interactive or not, follow the same steps.

## Start

1. Read the brief: `Job`, `Run` (`<receipt>-<n>`, or `samples-<listing>-<n>` for a samples run), `Notes`, and the lines after it that name REPO, the etsy-listings checkout of the server that started the run, and that server. Run every `etsy-listings` command in this skill the way those lines say (`uv run --project "REPO" etsy-listings …`, and `--server <address>` on each `etsy-listings design` command), so a run started from a branch uses that branch's code and server. Without those lines, use `etsy-listings` as it is.
2. Run `etsy-listings design context RUN`. It prints JSON:
   - `order`: the variant, `answers` (keyed by question id; a photo answer is a path inside the order folder), `versions`, `current_version`;
   - `custom`: the listing's `brief` (the look, with `{placeholders}`), `questions` (each `fills` one placeholder), `proofs` (one model per proof), `style_reference`;
   - `allowed_models` and `budget` (`max_generations`, `max_spend`, `max_versions`, `providers`, `kittl_reserve_per_day`);
   - `paths`: `order`, `photo`, `versions`, `run` and, when the listing has one, `style_reference`.
3. Log each step as one line with `etsy-listings design log RUN "<line>"`; the seller reads them on the order's timeline.

Done when you know the job, the answers and every path you need.

## The helper and the budget

`kie_designs.py` is `uv run --project REPO python REPO/.claude/skills/custom-order-design/kie_designs.py`, where REPO is the etsy-listings checkout the brief names. A session without such a brief in a workspace's T3 project uses the checkout the workspace's `.claude/skills/custom-order-design` links to; the workspace itself is never REPO. In the repo, REPO is the folder that holds this skill's `.claude` folder. Its `--help` lists the commands. RUN below is `paths.run`.

Every generation goes through it, because it keeps the run's ledger (`ledger.jsonl` in RUN): it reserves each generation first and refuses one that would pass `max_generations` or `max_spend` or use a model outside `allowed_models`. It charges each generation the price the app wrote in the budget's `model_costs`. A refusal means the budget is spent: stop generating and finish with what you have. There is no other stop signal; the app's timeout is the backstop.

Before the run's first generation, get the provider order. Call `kittl-list-teams`, then `kittl-get-token-balance` for the default team, and run `kie_designs.py order RUN --kittl-monthly-remaining <balance.monthly.remaining> --kittl-monthly-expires <balance.monthly.expiresAt>`; when a Kittl call fails or Kittl isn't connected, run `kie_designs.py order RUN` alone. It prints JSON: `providers` is the order to use, and `reason` goes in the log. It also saves the balances it saw in the run folder, where the seller's Admin page reads them, so run it even when you already know the order. The order keeps the credits a day the seller saves for using Kittl by hand. Use the providers in that order, moving to the next only when one reports it is out of credits.

For Kittl, with the same model: `kie_designs.py reserve RUN MODEL --provider kittl` before each generation (it refuses like `generate`), then `kittl-get-ai-generation-guidance` and `kittl-generate-media` with the model at 2K and the crop and style reference uploaded through `kittl-upload-image`. Save the result where `generate` would, and `kie_designs.py refund RUN ENTRY` when the Kittl job fails. Kittl's upload URLs are public and need no login; the seller accepted on 2026-12-03 that buyer photos go there whenever Kittl generates.

## Jobs

### photo-check

Look at every photo answer: PHOTO is `paths.order` joined with the answer, such as `<paths.order>/photo/1.jpg`. A usable photo shows the whole subject's face clearly enough to keep its markings and eye colour. Crop it tightly to the subject with a small margin, leaving out the room and anything else around it: a sofa left in the crop ends up painted into the design.

- Usable: `kie_designs.py crop PHOTO RUN/crop.png --box L T R B`, with the box's left, top, right and bottom as shares of the photo's width and height (`0.2 0.1 0.8 0.7`). Look at the crop, widen or tighten it until it holds the whole subject and little else, then `etsy-listings design photo-crop RUN RUN/crop.png`.
- Not usable (blurred, too dark, the subject cut off or hidden, a different subject from the one ordered): `etsy-listings design photo-crop RUN --problem "<one sentence to the buyer>"`. The photo request quotes it word for word, so write it to the buyer, plainly and kindly.

Done when `photo-crop` has saved a crop or a problem.

### generate

Make one version per entry in `custom.proofs`, with that entry's model.

1. Write the look: `custom.brief` with each `{placeholder}` replaced by the answer of the question that fills it. A photo question's placeholder becomes a few words naming the subject in the crop, such as "brindle French bulldog". Save it to `RUN/look.txt`.
2. The buyer's text is the answer to a text question, exactly as typed; none when the buyer gave none.
3. For each proof: `kie_designs.py generate RUN MODEL RUN/<model>-<n>.png --look RUN/look.txt [--text "TEXT"] --image <paths.photo>/crop.png --image <paths.style_reference>`. The crop goes first and the reference second, as the prompt names them; with no `paths.style_reference`, send the crop alone.
4. Inspect it (below). A design that fails is generated again within the budget, with one added sentence in the look naming the fix.
5. Add it (below).

Done when every proof has a version added, or the budget refused the next generation.

### edit

Change the current version as the notes say. The current version is `<paths.versions>/<order.current_version>.png`.

1. Write the change to `RUN/change.txt`: the notes, as one instruction to the model.
2. `kie_designs.py edit RUN MODEL CURRENT RUN/edit-<n>.png --change RUN/change.txt`, with the model that made the current version when the listing still allows it.
3. Inspect and add it.

A misspelled word is fixed by generating the design again (the generate steps), not by an edit: an edit leaves a ghost of the removed word.

Done when one edited version is added, or the budget refused the next generation.

### classify

The notes hold a buyer's message about their order. Read it beside the proofs the buyer has seen (`order.proofs_sent` names their versions; the files are `<paths.versions>/<version>.png`) and say what it is:

- `approval`: the buyer approves a proof as it is;
- `changes`: the buyer wants something changed; write `change_notes` as the instruction an edit run would follow;
- `question`: the buyer asks something the seller answers;
- `note`: anything else, such as thanks or shipping details.

Generate nothing. Done when the classification and a one-line summary are written.

### samples

The listing's samples stand in for orders, so the seller can judge the brief and the proofs before buyers see them. A samples run has no order: `design context` gives `order` as null and lists `samples` instead, each with its `id`, `label` and `answers` (keyed by question id; a photo answer is the photo's absolute path), plus `paths.samples`. The budget covers every sample.

For each sample, follow the generate steps with that sample's answers, its photo in place of the crop (crop it to the subject first with `kie_designs.py crop` into RUN, as the photo check would), and `--sample ID` on every `add-version`, so the proof lands on that sample.

Done when every sample has a proof for each entry in `custom.proofs`, or the budget refused the next generation.

### print-file

The seller opened this session from an approved order whose print file failed its checks; the brief says which. The buyer approved `order.current_version`, `<paths.versions>/<order.current_version>.png`, and that design must not change: add no versions. Make a print file from it that passes (for example, cut it out of its magenta key colour with hard edges so nothing is semi-transparent, at least the garment's print area in pixels), then `etsy-listings design print-file RUN IMAGE`. The app checks it at once: when it passes, the Printify order follows and the session closes; when it fails, the order stays blocked with the checks it failed, and you can try again.

Done when a supplied print file passes, or the seller stops the session.

## Inspecting a design

Run `etsy-listings design check RUN IMAGE` for the mechanical checks (the magenta key colour left around the artwork, clear of the canvas edge, 2K). Then look at the design yourself for each of these:

- the buyer's text misspelled, or any text when the buyer gave none;
- lettering copied from the style reference;
- the likeness lost: markings, patches, colours, ear shape or eye colour that differ from the photo;
- a faded strip of the reference pasted along the canvas, usually at the bottom;
- the design stretched or squashed compared with the photo;
- a shirt, model, scene or background drawn around the design.

A failure is generated again within the budget. When the budget runs out, the best design is added with a warning naming what it still fails.

## Adding a version

`etsy-listings design add-version RUN IMAGE --model MODEL --verdict "<what you checked and found>" [--warning "<what it still fails>"] [--sample ID]`, with `--sample` only in a samples run. The app re-runs the checks, keeps any failure in the version's warning, and refuses a model the listing doesn't allow or a run past `max_versions`. It answers the saved version as JSON; its `id` goes in your output. The app trusts these saved versions, not your output's list.

## Finishing

Get the spend with `kie_designs.py spend RUN`. Answer with JSON that matches the app's output schema, `src/etsy_listings/core/application/resources/design-run.schema.json` in REPO: always a `summary` (one or two sentences for the timeline), the `versions` you added, and `spend`. The examples below are tested against it.

`photo-check` output:

```json
{
  "summary": "The photo shows the dog's whole face in good light; cropped to the head and shoulders.",
  "photo_problem": null,
  "spend": 0
}
```

`generate` output:

```json
{
  "summary": "Two proofs: Nano Banana keeps the woodcut style, GPT Image keeps the brindle and the bat ears. The first Nano Banana try copied the reference's lettering and was made again.",
  "versions": [
    {"id": "v1", "model": "nano-banana-2.1", "verdict": "Name spelled REX, markings and eye colour match, no reference lettering."},
    {"id": "v2", "model": "gpt-image-2", "verdict": "Likeness close, name spelled REX, key colour clean."}
  ],
  "spend": 0.11
}
```

`edit` output:

```json
{
  "summary": "Made the collar red as the buyer asked; the rest is unchanged.",
  "versions": [
    {"id": "v3", "model": "nano-banana-2.1", "verdict": "Collar red, face and lettering unchanged.", "warning": "A faint edge of the old collar shows under the chin."}
  ],
  "spend": 0.03
}
```

`classify` output:

```json
{
  "summary": "The buyer likes the second proof but wants the name in capitals.",
  "classification": "changes",
  "change_notes": "On the second proof, write the name REX in capital letters; change nothing else.",
  "spend": 0
}
```

`samples` output:

```json
{
  "summary": "Proofs for both samples. The tabby sample's Nano Banana proof lost its stripes after three tries and carries a warning.",
  "versions": [
    {"id": "v1", "model": "nano-banana-2.1", "verdict": "Spaniel: likeness and style match."},
    {"id": "v2", "model": "gpt-image-2", "verdict": "Spaniel: likeness close, no text as asked."},
    {"id": "v3", "model": "nano-banana-2.1", "verdict": "Tabby: style matches.", "warning": "The tabby's stripes are simplified to patches."},
    {"id": "v4", "model": "gpt-image-2", "verdict": "Tabby: stripes and green eyes kept."}
  ],
  "spend": 0.22
}
```
