---
name: custom-order-design
description: Design work on a custom order, or on a custom listing's samples, in that order's or listing's one T3 thread - each job the app sends (photo-check, generate, edit, samples or print-file) is a turn ended with `etsy-listings design finish`, a buyer reply to read or a seller message to place is a turn ended with `etsy-listings design reading`, and the seller's own requests go through a seller session. Use when a brief names this skill or a design run id (<receipt>-<n>), or the seller wants to work on a custom order's design with an agent.
---

# Custom order design

An order has one T3 thread for all its design work, and a custom listing one for its samples. Each job the app sends into the thread is one turn of one design run: the brief names the job and the run id, and `etsy-listings design context` gives the order's facts. Your work reaches the app only through the `etsy-listings design …` commands, and every app turn ends with `etsy-listings design finish` (*Ending a turn*). You read the order folder and the listing folder freely. The seller and the app own everything else: messages to the buyer, the order's status and Printify. When the seller, in this thread, asks for something those commands can't do, say so and leave it to them.

Later turns in the same thread are other runs: always use the run id of the brief you are answering. A turn that asks you to read a buyer's reply has no run (*Reading a buyer's reply*). The seller may also write in the thread themselves (*The seller's own requests*).

## Start

1. Read the brief: `Job`, `Run` (`<receipt>-<n>`, or `samples-<listing>-<n>` for a samples run), `Notes`, and the lines after it that name REPO, the etsy-listings checkout of the server that started the run, and that server. Run every `etsy-listings` command in this skill the way those lines say (`uv run --project "REPO" etsy-listings …`, and `--server <address>` on each `etsy-listings design` command), so a run started from a branch uses that branch's code and server. Without those lines, use the ones from the thread's latest brief, or `etsy-listings` as it is.
2. Run `etsy-listings design context RUN` at the start of every turn, the seller's turns included, even when you read it earlier in the thread: the seller may have changed the listing's brief, its proofs or a sample in the app since, and nobody tells the thread. It prints JSON:
   - `order`: the variant, `answers` (keyed by question id; a photo answer is a path inside the order folder), `versions`, `current_version`;
   - `buyer_messages`: each with its `id`, what the buyer said, the note they left at checkout first (`at_checkout`), then their Etsy messages. The buyer's wishes there count as much as the answers: a feature they ask to keep, such as glasses or a hat, belongs in the design;
   - `custom`: the listing's `brief` (the look, with `{placeholders}`), `questions` (each `fills` one placeholder), `proofs` (one model per proof), `style_reference`;
   - `allowed_models` and `budget` (`max_generations`, `max_spend`, `max_versions`, null in a seller session, `providers`, `kittl_reserve_per_day`);
   - `paths`: `order`, `photo`, `versions`, `run` and, when the listing has one, `style_reference`.
3. Log each step as one line with `etsy-listings design log RUN "<line>"`; the seller reads them on the order's timeline.

Done when you know the job, the answers and every path you need.

## The helper and the budget

`kie_designs.py` is `uv run --project REPO python REPO/.claude/skills/custom-order-design/kie_designs.py`, where REPO is the etsy-listings checkout the brief names. A thread without such a brief in a workspace's T3 project uses the checkout the workspace's `.claude/skills/custom-order-design` links to; the workspace itself is never REPO. In the repo, REPO is the folder that holds this skill's `.claude` folder. Its `--help` lists the commands. RUN below is `paths.run`.

Every generation goes through it, because it keeps the run's ledger (`ledger.jsonl` in RUN): it reserves each generation first and refuses one that would pass `max_generations` or `max_spend` or use a model outside `allowed_models`. It charges each generation the price the app wrote in the budget's `model_costs`. A refusal means the budget is spent: stop generating and finish with what you have. There is no other stop signal; the app's timeout is the backstop.

Before the run's first generation, get the provider order. Call `kittl-list-teams`, then `kittl-get-token-balance` for the default team, and run `kie_designs.py order RUN --kittl-monthly-remaining <balance.monthly.remaining> --kittl-monthly-expires <balance.monthly.expiresAt>`; when a Kittl call fails or Kittl isn't connected, run `kie_designs.py order RUN` alone. It prints JSON: `providers` is the order to use, and `reason` goes in the log. It also saves the balances it saw in the run folder, where the seller's Admin page reads them, so run it even when you already know the order. The order keeps the credits a day the seller saves for using Kittl by hand. Use the providers in that order, moving to the next only when one reports it is out of credits.

For Kittl, with the same model: `kie_designs.py reserve RUN MODEL --provider kittl` before each generation (it refuses like `generate`), then `kittl-get-ai-generation-guidance` and `kittl-generate-media` with the model at 2K and the crop and style reference uploaded through `kittl-upload-image`. Save the result where `generate` would, and `kie_designs.py refund RUN ENTRY` when the Kittl job fails. Kittl's upload URLs are public and need no login; the seller accepted on 2026-12-03 that buyer photos go there whenever Kittl generates.

## Jobs

### photo-check

Look at every photo answer: PHOTO is `paths.order` joined with the answer, such as `<paths.order>/photo/1.jpg`. A usable photo shows the whole subject's face clearly enough to keep its markings and eye colour. Crop it tightly to the subject with a small margin, leaving out the room and anything else around it: a sofa left in the crop ends up painted into the design.

- Usable: `kie_designs.py crop PHOTO RUN/crop.png --box L T R B`, with the box's left, top, right and bottom as shares of the photo's width and height (`0.2 0.1 0.8 0.7`). Look at the crop, widen or tighten it until it holds the whole subject and little else, then `etsy-listings design photo-crop RUN RUN/crop.png`.
- Not usable (blurred, too dark, the subject cut off or hidden, a different subject from the one ordered): `etsy-listings design photo-crop RUN --problem "<one sentence to the buyer>"`. Something the buyer's messages ask to keep is no problem, even when it hides markings or eye colour: crop with it. The photo request quotes it word for word, so write it to the buyer, plainly and kindly.

Done when `photo-crop` has saved a crop or a problem.

### generate

Make one version per entry in `custom.proofs`, with that entry's model.

1. Write the look: `custom.brief` with each `{placeholder}` replaced by the answer of the question that fills it. A photo question's placeholder becomes a few words naming the subject in the crop, such as "brindle French bulldog". Save it to `RUN/look.txt`.
2. The buyer's text is the answer to a text question, exactly as typed; none when the buyer gave none. Add a sentence to the look for each wish in `buyer_messages` about the design, such as "keep the sunglasses he wears in the photo".
3. For each proof: `kie_designs.py generate RUN MODEL RUN/<model>-<n>.png --look RUN/look.txt [--text "TEXT"] --image <paths.photo>/crop.png --image <paths.style_reference>`. The crop goes first and the reference second, as the prompt names them; with no `paths.style_reference`, send the crop alone. When `<paths.photo>/crop.png` is missing (the photo check saved none, and the seller had it generate anyway), crop the photo as *photo-check* does into `RUN/crop.png` and send that.
4. Inspect it (below). A design that fails is generated again within the budget, with one added sentence in the look naming the fix.
5. Add it (below).

Done when every proof has a version added, or the budget refused the next generation.

### edit

Change the current version as the notes say. The current version is `<paths.versions>/<order.current_version>.png`.

1. Write the change to `RUN/change.txt`: the notes, as one instruction to the model.
2. `kie_designs.py edit RUN MODEL CURRENT RUN/edit-<n>.png --change RUN/change.txt`, with the model that made the current version when the listing still allows it. Versions are saved cut out, and the helper puts the version back on the key colour before it sends it. For an edit through Kittl, upload what `kie_designs.py keyed MODEL CURRENT RUN/current.png` writes, not the version.
3. Inspect and add it.

A misspelled word is fixed by generating the design again (the generate steps), not by an edit: an edit leaves a ghost of the removed word.

Done when one edited version is added, or the budget refused the next generation.

### samples

The listing's samples stand in for orders, so the seller can judge the brief and the proofs before buyers see them. A samples run has no order: `design context` gives `order` as null and lists `samples` instead, each with its `id`, `label` and `answers` (keyed by question id; a photo answer is the photo's absolute path), plus `paths.samples`. The budget covers every sample.

For each sample, follow the generate steps with that sample's answers, its photo in place of the crop (crop it to the subject first with `kie_designs.py crop` into RUN, as the photo check would), and `--sample ID` on every `add-version`, so the proof lands on that sample. A sample keeps one proof per model: a new proof replaces the sample's proof from the same model and keeps its id (`s1/v1`), so the listing's mockups that print it follow, and the app keeps the old one in the sample's history. To redo one model's proof, add just that one.

Done when every sample has a proof for each entry in `custom.proofs`, or the budget refused the next generation.

### print-file

The seller pressed **Fix with an agent** on an approved order whose print file failed its checks; the brief says which. The buyer approved `order.current_version`, `<paths.versions>/<order.current_version>.png`, and that design must not change: add no versions. It is already cut out at the garment's print size. Make a print file from it that passes (for example, harden its edges so nothing is semi-transparent, keeping at least the garment's print area in pixels), then `etsy-listings design print-file RUN IMAGE`. The app checks it at once: when it passes, the Printify order follows; when it fails, the order stays blocked with the checks it failed, and you can try again.

Done when a supplied print file passes, or you can't make one that does; say which when you finish.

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

`etsy-listings design add-version RUN IMAGE --model MODEL --verdict "<what you checked and found>" [--warning "<what it still fails>"] [--sample ID]`, with `--sample` only on a listing's samples. The app re-runs the checks, keeps any failure in the version's warning, and refuses a model the listing doesn't allow or a run past `max_versions`. It then upscales the design, cuts it off its key colour and saves only that, at the garment's print size, so pass IMAGE as it was generated, magenta included, and add one version at a time: each takes about half a minute. It refuses a design with no key colour left to cut. It answers the saved version as JSON. The app trusts these saved versions, not what you say of them.

## Ending a turn

Every app turn ends with `etsy-listings design finish RUN`, after the job's last write and before your closing words. It is how the app learns the run is over: it records the run's end on the timeline and moves the order on. If you end a turn to wait on a render, the run stays open: come back and `finish` it before its time limit, which is the only thing that stops it. Give a `--summary` of one or two sentences for the timeline. `--spend` is optional: the app reads the run's ledger when you leave it out (`kie_designs.py spend RUN` prints the same figure). The app trusts the versions `add-version` saved, so `finish` doesn't list them.

`photo-check`:

```sh
etsy-listings design finish RUN --summary "The photo shows the dog's whole face in good light; cropped to the head and shoulders."
```

`generate`:

```sh
etsy-listings design finish RUN --summary "Two proofs: Nano Banana keeps the woodcut style, GPT Image keeps the brindle and the bat ears. The first Nano Banana try copied the reference's lettering and was made again." --spend 0.11
```

`edit`:

```sh
etsy-listings design finish RUN --summary "Made the collar red as the buyer asked; the rest is unchanged."
```

`samples`:

```sh
etsy-listings design finish RUN --summary "Proofs for both samples. The tabby sample's Nano Banana proof lost its stripes after three tries and carries a warning." --spend 0.22
```

`print-file`:

```sh
etsy-listings design finish RUN --summary "Hardened the approved design's edges; the supplied print file passed."
```

A photo check that fails the photo still ends with `finish`; the sentence it saved with `photo-crop --problem` is what the app applies.

### Asking the seller

When you need the seller to decide something you can't (which of two pets, an answer that contradicts the photo), end the turn with the question instead:

```sh
etsy-listings design finish RUN --asking "Two dogs are in the photo. Which one is Maple?"
```

The run waits for the seller's answer in this thread. Their reply continues the same run, with the same budget and the same RUN: carry on, then `finish` it (or `--asking` again). A question nobody answers for 4 hours stops the run.

## Reading a buyer's reply

The app sends each buyer reply it hasn't read as a turn of its own in this thread, with no run, `Job` or `design context`: the brief quotes the buyer's words, names the proofs they saw (or, after the order was delivered, the shop's check-in), lists the readings to choose from and gives the command. The order's stage picks the readings: `approval`, `changes`, `question` or `note` while a proof waits on the buyer; `happy`, `unhappy`, `question` or `unclear` after delivery. Look at the proofs the brief names, choose one reading, record it with the reply's message id from the brief, and end the turn; there is no `design finish`. Generate nothing and change nothing else: a change request's edit comes into this thread as its own run.

```sh
etsy-listings design reading RECEIPT MESSAGE changes --note "On the second proof, write the name REX in capital letters; change nothing else."
```

For `changes`, `--note` is the instruction the edit run follows; for any other reading, why it reads so, in a few words. The app refuses a reading outside the brief's list, and one for a reply already read. A turn that records nothing is sent again later, then left to the seller.

## Placing a message the seller sent

A message the seller sent that reads like none of the shop's drafts comes as the same kind of turn: the brief quotes the seller's words and each draft it could be, reworded, with its kind. Choose the kind whose job the message does, or `own_words` when it does none of their jobs, and record it with the same command:

```sh
etsy-listings design reading RECEIPT MESSAGE proof
```

The app moves the order as that message would, so choose a draft's kind only when the message really is it.

## The seller's own requests

The seller can write in this thread at any time. When they ask for a change and no run of yours is waiting on them (no question you asked is open), open a seller session first:

```sh
etsy-listings design session RECEIPT
etsy-listings design session LISTING
```

It prints `{"run": "<run id>"}`: use that run id for every `etsy-listings design` command below, and run the job's steps as the seller asks. A session spans as many turns as the conversation needs and has no `finish`. Its budget is the shop's per-run spend cap, through its own ledger in its run folder, and it has no version cap. It closes when the app sends its next job into this thread, when the buyer approves, or after an hour with no writes; a write it refuses then says so, and `design session` opens a new one. When its budget is spent, the helper and then the app refuse more: tell the seller, and if they say to carry on, run `design session` again for a fresh one.

A session's first version, like any run's, moves an order waiting on its first proof to Proof ready.

A session takes whatever the order's state (`order.status` in `design context`) is waiting for, through the same rules as the order page; the app refuses an action the state can't take now, and says why:

| The seller wants | Command (RUN is the session's run) | Takes it while |
|---|---|---|
| The photo used as it is, past a failed photo check | crop as *photo-check* does, then `photo-crop RUN RUN/crop.png`: the app accepts the photo and queues the generate run. A version you add in the session on the buyer's photo accepts it too, and the order goes to Pick a proof | `needs_photo` |
| A different sentence in the photo request | `photo-crop RUN --problem "<sentence>"` | `needs_photo` |
| Fresh designs, as **Generate anyway** | `generate RUN --notes "<what the seller said>"` | `needs_photo` and the editable states |
| A change made by an edit run, or **Make it anyway** on an extra revision request | `edit RUN --notes "<the change>"`; with no notes on `extra_revision_requested`, the buyer's change notes | the editable states |
| A version as the proof | `pick RUN v<n>` (a version you add yourself isn't picked until you pick it) | `awaiting_review`, `proof_ready` |
| A buyer message read again | `reclassify RUN <id> <approval\|changes\|question\|note>`, with the message's `id` from `buyer_messages` | after a reading turn read it |
| A failed print file fixed | `print-file RUN IMAGE` from the approved version, checked at once; add no versions | `blocked` on its print file |

A queued run comes into this thread as the next job, with the notes in its brief, and closes the session. Answering the buyer and anything in Printify stay with the seller.
