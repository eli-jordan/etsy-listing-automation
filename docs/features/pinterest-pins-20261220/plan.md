# Weekly Pinterest pins implementation plan

Written 2026-12-21 from the [spec](spec.md), the [technical design](technical-design.md) and the
[interactions document](interactions.md). Status: in progress since 2026-12-21. This plan owns the delivery
sequence:

- **spec.md** owns what the feature does;
- **technical-design.md** owns how it is built, with
  [ADR-0079](../../adr/0079-build-pinterest-pin-weeks-with-an-agent-and-post-by-bulk-csv.md);
- **interactions.md** owns UI behaviour, and its *What to copy and what not to* says which
  prototype code to lift.

Cite their sections rather than restating them.

The UI mockup is the clickable prototype on `feat/pinterest-pin-prototypes-1` (commit
`70121c41b`, pushed), with screenshots in [mockups/](mockups/). The prototype branch never
merges.

## Decisions

| Id | Decision |
|---|---|
| P0 | Every delegate runs on `claudeAgent` `claude-opus-5-5` at **medium** effort, whatever the PR's difficulty. Fall back down the implement-stack skill's table only when Claude has no headroom. |
| P1 | The order follows the seller's slices: app-made pins, review and CSV posting first (PRs 1–9, after which real pins can go out), then AI scenes, the slideshow, Pinterest SEO, and read-back with stats. API posting is not in this plan. *The recommended answer to the slice question (Q26), taken as agreed when the seller started the stack on 2026-12-21.* |
| P2 | When the month's Kittl scenes run out, AI-scene slots get app-made pins (spec, *What a pin looks like*). *The recommended answer to Q25, taken as agreed when the seller started the stack.* Kie is not used. |
| P3 | Until PR 12, the agent writes one title and description per pin itself from the listing's Etsy title and tags, and `pin add` stores it as the pin's only variant. PR 12 adds the stored SEO variants. |
| P4 | Nothing in CI reaches Pinterest, Kittl, GitHub Pages or a real T3 thread. The fake T3 client plays the agent in integration tests; renders run for real on fixture images. |
| P5 | The simulator seeds a ready pin week from PR 5 on, so every UI PR can be clicked through on the simulator port and screenshotted beside the prototype's frames. |
| P6 | No PR touches deploy, the editor or the Images tab, so the GitHub e2e workflow runs once, on the top of the stack (G4). If it fails, bisect down the stack. |
| P7 | The live workspace is never used by a delegate. The first real pin week runs in PR 14, with the seller, after the stack is merged and deployed. |
| P8 | Code and records say **pin week**, never batch (technical design, *Words*): `batches` and `batch_rows` already exist for listing batches. |

## Delivery sequence

| PR | Title | Difficulty |
|---|---|---|
| 0 | Stack base: docs, ADR and mockup screenshots | — |
| 1 | `pinterest.yaml`: settings, occasions and listing matching | standard |
| 2 | Records, signals and the shortlist | hard |
| 3 | Pin rendering: plain mockup, artwork alone, the logo and AI-scene intake | standard |
| 4 | Pin weeks and the agent: the build, the CLI and the skill | hard |
| 5 | Review API and the simulator's seeded week | standard |
| 6 | The desktop week | standard |
| 7 | The phone week | standard |
| 8 | This Year and Settings | standard |
| 9 | Posting: the CSV, post and verify turns, reminders | hard |
| 10 | AI scenes: remakes, prompts and the monthly budget | standard |
| 11 | The slideshow | standard |
| 12 | Pinterest SEO variants | standard |
| 13 | Read-back, Pin stats and auto-adjust | hard |
| 14 | Going live: guide and the first real week | mechanical |

Size: aim for under about 1,500 changed lines per PR, not counting the regenerated OpenAPI and
client files, lockfiles and lifted prototype CSS. A PR that can't fit splits at a seam the
orchestrator agrees, not mid-feature.

### PR 0 — Stack base: docs, ADR and mockup screenshots

Not implemented by a delegate; the orchestrator commits it on a branch from `main` and opens its
PR.

Scope:

- `docs/features/pinterest-pins-20261220/`: `spec.md`, `technical-design.md`,
  `interactions.md`, this plan, `spikes.md`, `mockups/*.png`.
- `docs/adr/0079-build-pinterest-pin-weeks-with-an-agent-and-post-by-bulk-csv.md` and its row in
  `docs/adr/README.md`.
- A *Weekly Pinterest pins* row in `docs/README.md`'s features table.
- Not the prototype code: it never merges (interactions, *The mockup*).

Exit when: the PR is open and G3 passes on it.

### PR 1 — `pinterest.yaml`: settings, occasions and listing matching

Technical design: *Configuration*, *Occasions and matching*. Spec: *This Year*, *Pins per week
and posting time*.

Scope:

- `PINTEREST_FILE = "pinterest.yaml"` in `core/workspace/layout.py`.
- `core/config/pinterest.py`: the models with their defaults; the twelve seeded occasions (names,
  rules and leads as in the prototype's `occasions.ts`; sections and keywords as suggestions);
  `agent` defaults copied from `custom_designs.design_runs` on first save.
- `core/pinterest/occasions.py`: `occurrences`, the active window, `in_season(week)`, and
  `matches(occasion, listings)` over the listing index.
- Read and comment-preserving write of `pinterest.yaml` through the workspace settings pattern.
- `server/api/pinterest.py` with the settings and occasions routes, the matched-listings route
  and **Suggest sections and keywords** (`T3Client.start_and_wait`, as the SEO `T3Provider`
  does); export OpenAPI and regenerate the client.

Exit when:

- tests cover: defaults with no file; seeding on first save; a save keeping the file's comments;
  each rule kind's date for 2027 and 2028 (Easter 2027-03-28 and 2028-04-16, Mother's Day as
  the 2nd Sunday in May, Thanksgiving as the 4th Thursday in November, a last-weekday rule);
  active windows across a year end (New Year's Eve with a 30-day lead); a month occasion's
  window; in-season for a week that only touches the window's edge; matching by section, by
  whole-word keyword (not a substring: "nye" doesn't match "canyon"), Always and Never;
  the suggest route with the fake T3 client returning a schema-shaped answer and a failure;
- G1 and G3 pass.

### PR 2 — Records, signals and the shortlist

Technical design: *Data model*, *Signals*, *The shortlist*, *Building a pin week* step 1.

Scope:

- `_migrate_state_v5` with `pinterest_weeks`, `pinterest_pins`, `pinterest_boards`,
  `pinterest_seo` and their indexes; add them to the exportable tables if the backup export
  lists state tables.
- `core/pinterest/model.py` (`PinWeek`, `Pin`, the status transitions as one function that
  refuses illegal moves) and `core/pinterest/store.py` (`PinterestStore`).
- `KV_PINTEREST_SCENES` and `KV_PINTEREST_AUTO` keys.
- `pinterest_signals` in `cache.db`; the Etsy shop-listings fetch (paged), the
  `pinterest_signals` daily timed job.
- `core/pinterest/signals.py` (units sold in 90 days from `orders`, mapped through the
  lockfile's Etsy id) and `core/pinterest/slots.py`.
- `core/pinterest/shortlist.py`.

Exit when:

- tests cover: the migration on an existing v4 database; store round trips; every allowed status
  move and a refused one; the signals fetch across two pages with the fake Etsy client; units
  sold with an order outside 90 days, a multi-quantity item and a listing with no lockfile;
  slots for 3, 7 and 10 a week with chosen days and the noon second pin; the shortlist's
  eligibility (inactive, pinned 27 days ago, pinned 29 days ago, not deployed), each reason, the
  ranking, quotas with the largest remainder, spill-over when seasonal is short, a listing in two
  reasons taken once, and a size of 3 × slots; the signals job registered daily (scheduler test);
- G1 and G3 pass.

### PR 3 — Pin rendering: plain mockup, artwork alone, the logo and AI-scene intake

Technical design: *Media and rendering* (all but the slideshow).

Scope:

- `core/pinterest/render.py`: the plain-mockup crop on the print-area centre with the "cuts the
  print" check, artwork alone on a colour, AI-scene intake, the logo through `LayerRenderer`,
  JPEG output.
- The render queue: one worker thread started and stopped in the server lifespan, with a fake
  synchronous queue for tests.
- Old week folders added to the daily `retention` job (8 weeks).

Exit when:

- tests cover: crop geometry for a centred and an off-centre print area, the clamp at the image
  edge, "cuts the print"; artwork scaling for a wide and a tall design; the logo's position and
  size; AI intake accepting 2:3 within 1% and refusing 1:1 and a 900 px image; output size
  1000 × 1500 for each pattern; a failed render recording its error; the queue's start and stop
  in the lifespan; retention deleting a 9-week-old folder and keeping a 7-week-old one;
- G1 and G3 pass.

### PR 4 — Pin weeks and the agent: the build, the CLI and the skill

Technical design: *Building a pin week*, *The CLI* (with its validation), *Timeout*, *Notifications*
(the ready pushes), *Timed jobs*, *The agent skills* (`build` and `remake` sections).
ADR-0079.

Scope:

- `core/application/pinterest/weeks.py`: the build (slots, shortlist, run folder, thread start
  with the `agent` settings), turns, `pin add`, `pin replace`, `week ready`, `turn failed`.
- `core/application/pinterest/jobs.py`: `pinterest_build` and `pinterest_turns` (build timeout
  only for now).
- The CLI-facing routes and `cli/pinterest.py` registered as the `pinterest` sub-app.
- The `pinterest` notification kind and the ready and ready-with-empty-days pushes.
- `.claude/skills/pinterest-week/SKILL.md` with the build and remake turns, written with the
  `writing-for-agents` skill.

Exit when:

- integration tests with the fake T3 client cover: a build at its prepare time and not before; no
  second build for the same week; the brief and run files; the thread title and the agent
  settings passed to `t3 thread start`; `pin add` filling slots, each validation error (slot
  taken, listing off the shortlist, pattern not allowed by the mix, missing source, title 101
  characters, description 501, `--new-board` wrong either way) returned together; a render error
  returned on the next call; `week ready` pushing once; the timeout marking the week ready with
  the empty-days push; a late `week ready` doing nothing more; `turn failed` pushing its reason;
  the CLI's JSON output;
- G1 and G3 pass.

### PR 5 — Review API and the simulator's seeded week

Technical design: *Review* (all routes but `remake` and `stats`). Spec: *Review*.

Scope:

- The review routes: current and given week, pin patch (status, text, variant, board), move,
  app-made image change, approve all, fill (with the board-matching rule), eligible listings,
  options; export OpenAPI and regenerate the client.
- `simulator`: seed a ready pin week (technical design, *Simulator and tests*) and use a fake T3
  client that records turns.

Exit when:

- tests cover: current week choosing `ready` over running; approve, skip, undo and remove; moving
  to an empty slot and swapping; refusing to move an uploading pin; an image change re-rendering;
  approve all skipping pins whose render isn't done; fill making a plain-mockup pin with the next
  variant or the Etsy title, an existing board by section overlap and a new board otherwise; the
  simulator starting with the seeded week and its renders present;
- G1 and G3 pass.

### PR 6 — The desktop week

Interactions: *Where it sits*, *Page head and tabs*, *The week on a desktop*, *Pin details*,
*Board*, *States and failures* (the states PRs 1–5 can produce).

Scope:

- `src/ui/src/pages/pinterest/`: the page with its tabs (This Year, Pin stats and Settings as
  placeholders until PRs 8 and 13), the week list with drag, the panel with Pin and Details,
  Change image (app-made choices only; AI choices arrive in PR 10), Edit text, variants, the
  board picker, day chips, Remove, Fill, Approve all.
- The sidebar entry and the Dashboard card; the routes.
- Lift the components named in interactions' *What to copy*; drop the rest.

Exit when:

- Vitest covers: the meta line for 7 and 3 a week; selection; approve, skip and undo; approve all;
  drag swap with the leaving and landed classes; dropping on an empty slot; locked pins; the
  panel's tab row with the status chip; Change image re-render spinner; Edit text's counters; the
  board picker's New board flow; Fill; Remove;
- a browser test on the simulator's seeded week shows the list, a drag swap and the Details tab;
- screenshots beside `mockups/desktop-01`–`03` in the PR body;
- G1, G2 and G3 pass.

### PR 7 — The phone week

Interactions: *The week on a phone*, *Pin details*, *Where it sits* (More).

Scope:

- The phone list (reorder, swipe to remove, tap to fill, Approve all), the pin page (pager,
  ⋯ menu, Skip and Approve), `ChangeImageSheet`, the Edit text sheet, the fill page; the More
  entry.

Exit when:

- Vitest covers: reorder giving pins the slots in order; locked rows; swipe to remove and the
  empty row; the pager moving between pins without deciding; Approve moving to the next pin to
  review and back to the list after the last; the ⋯ menu's actions;
- a browser test at 390 × 844 shows the list and the pin page;
- screenshots beside `mockups/phone-02` and `phone-03` in the PR body;
- G1, G2 and G3 pass.

### PR 8 — This Year and Settings

Interactions: *This Year*, *Settings*. Spec: *This Year*, *Which listings get pinned*.

Scope:

- The This Year tab: the list with today marked, the occasion form with every rule kind, the
  matched-listings dialog with Always and Never, Add occasion, Suggest.
- The Settings tab: Schedule, Adjusted from clicks (the split bar and Auto-adjust switches,
  showing the automatic values once PR 13 provides them, the defaults until then), AI scenes
  (budget and meter).

Exit when:

- Vitest covers: the list's order across a year end; the active highlight; each rule kind in the
  form; Always and Never; Suggest filling chips; deleting; the split bar keeping 100 and locking
  when auto; the steppers; the meter;
- a browser test saves an occasion and a schedule change and reloads them;
- screenshots beside `mockups/desktop-04`, `desktop-06`, `phone-04` and `phone-05`;
- G1, G2 and G3 pass.

### PR 9 — Posting: the CSV, post and verify turns, reminders

Technical design: *Posting*, *Notifications* (reminder and failures), *Timed jobs*, *The agent
skills* (`post` and `verify` sections). Spec: *Posting*, *Review* (deadline).

Scope:

- `core/pinterest/csv.py`.
- `pinterest_turns`: post turns (debounce, the 3-hour rule, dropping), verify 3 hours after
  `uploaded`, `scheduled → posted`, `dropped`, the Sunday 6 pm reminder.
- `week uploaded`, `week verified` routes and CLI commands; boards seen at verify.
- The skill's `post` and `verify` sections, including the Pages clone, pruning, waiting for 200
  and the Bulk create Pins steps.
- UI: the Uploading, Scheduled, Posted, Didn't post and Missed states, Try again, and the
  posting-needs-you banner.

Exit when:

- tests cover: the CSV's columns and values for an image and a video pin, the publish date
  converted to the account's zone, keywords; a post turn after the debounce and not before; one
  upload for a run of approvals; no post turn while one is in flight; a pin 2 hours from its slot
  dropped with a reason; `uploaded` moving pins and setting the verify time; the verify turn sent
  at 3 hours; `verified` with a scheduled pin, a failed pin (back to approved, push) and a new
  board recorded; `scheduled → posted` at the slot time; `pending → dropped`; the reminder once on
  Sunday at 6 pm and not when nothing waits; `turn failed` retried on the next run;
- Vitest covers each new state and Try again;
- G1, G2 and G3 pass.

After PR 9 the feature can post real pins (P1).

### PR 10 — AI scenes: remakes, prompts and the monthly budget

Technical design: *Review* (`remake`), *Media and rendering* (AI scene), *The scene budget*
in *Data model*, *The agent skills* (Kittl prompting and checking). Spec: *What a pin looks
like*.

Scope:

- The remake route and turn; `pin replace` counting the scene; the budget in the brief's
  `mix.json`, with AI slots going to app-made patterns when it is used up (P2).
- UI: AI model shot and AI flat lay in Change image, Edit prompt, Remaking, Prompt used, the
  disabled state when the budget is used up.
- The skill's Kittl section (Nano Banana, 2:3, 2K, the print as reference, the check and one
  retry).

Exit when:

- tests cover: a remake sending a turn with the pin, pattern and prompt; two remakes queuing; an
  approved pin going back to pending when remade; the budget counting new and replaced scenes,
  resetting with the month, and refusing an AI pattern when used up; `mix.json` without AI slots
  when the budget is gone;
- Vitest covers Edit prompt, Remaking and the disabled choices;
- G1, G2 and G3 pass.

### PR 11 — The slideshow

Technical design: *Media and rendering* (slideshow). Spec: *What a pin looks like*.

Scope:

- `core/pinterest/video.py`; the `video` pattern in `pin add`, fill-free (the agent picks it),
  the render queue and the CSV's Thumbnail.
- UI: `PinPlayer` in the Pin tab, the details and the phone page.

Exit when:

- tests cover: an MP4 of the right size, frame rate, codec (`h264`, `yuv420p`) and length for 4
  and 6 slides, probed with the existing PyAV metadata helper; the cover file; the logo on the
  first frame; a listing with fewer than 4 gallery images refused with a reason;
- Vitest covers the player's play and pause;
- G1, G2 and G3 pass.

### PR 12 — Pinterest SEO variants

Technical design: *The agent skills* (`pinterest-seo`), *Data model* (`pinterest_seo`). Spec:
*Wording*.

Scope:

- `seo show` and `seo set` routes and CLI commands with the length checks; marking a variant
  used at upload; unused variants in `shortlist.json`; fill using the next unused variant.
- `.claude/skills/pinterest-seo/SKILL.md`; the `pinterest-week` skill calling it when a listing
  has no unused variants (replacing P3's interim wording).
- UI: the variants list shows every stored variant.

Exit when:

- tests cover: `seo set` replacing variants and refusing 101/501 characters; a variant marked
  used at upload and not offered again; a listing with all variants used reported as needing new
  ones in `shortlist.json`; fill picking the next unused one;
- G1, G2 and G3 pass.

### PR 13 — Read-back, Pin stats and auto-adjust

Technical design: *Read-back and stats*, *Auto-adjust*. Interactions: *Pin stats*, *Settings*
(automatic values). Spec: *After posting*, *Which listings get pinned* (auto-adjust).

Scope:

- The Monday read-back turn; `week readback` route and CLI; boards replaced from the read-back;
  stats snapshots on pins; pin URLs.
- `core/pinterest/adjust.py` run after each read-back, writing `KV_PINTEREST_AUTO`.
- `GET /api/pinterest/stats`; the Pin stats tab; the automatic values and reasons in Settings;
  On Pinterest links and per-pin stats in Pin details.
- The skill's `readback` section.

Exit when:

- tests cover: the read-back turn on Monday at 9 am, once, to the right thread; matching found
  pins by title, board and date, including a pin not found; boards replaced; stats snapshots;
  auto-adjust doing nothing under 20 clicks, moving at most 10 points, clamping to 10–70, keeping
  100, and the mix keeping at least one app-made slot; the stats route's totals and weekly
  series for each range;
- Vitest covers the range dropdown, the tiles' order, the inset, the weekly-only note and the
  empty state;
- screenshots beside `mockups/desktop-05` in the PR body;
- G1, G2 and G3 pass.

### PR 14 — Going live: guide and the first real week

Scope:

- `docs/guides/pinterest-pins.md`: the one-time setup (the Pages clone path in `pinterest.yaml`,
  the logo file, Chrome signed in to Pinterest, the notification switch) and what each push
  means.
- `src/ui/AGENTS.md` and root `AGENTS.md`: one bullet each on the Pinterest page and the
  `etsy-listings pinterest` CLI.
- `docs/features/pinterest-pins-20261220/check.md`: the steps the seller runs with the
  orchestrator after deploy, and a place to record the result:
  1. a pin week builds at its prepare time (or by moving `prepare` a few minutes ahead), and the
     ready push arrives;
  2. review on the phone: approve some, skip one, change one image, change one board;
  3. the post turn pushes media and uploads the CSV; the verify turn marks pins scheduled;
  4. the first pin appears on Pinterest at its time with the Share & Save link and a Rich Pin;
  5. Monday's read-back records its link.

Exit when: G1 and G3 pass, G4 passes on this PR's head before the stack merges (P6), the guide
and check are merged, and the seller has run the check and
its result is recorded. A failed step goes back to the PR that owns it.

## Shared gates

| Id | Gate |
|---|---|
| G1 | `uv run poe check` passes (with `PYTEST_XDIST_AUTO_NUM_WORKERS=4` and `env -u ETSY_LISTINGS_ROOT`); only one full suite on the machine at a time. |
| G2 | `uv run pytest -m browser` passes, after `npm run build` in `src/ui` (`poe check` doesn't build `src/ui/dist`). |
| G3 | CI is green on the PR's final head. |
| G4 | The GitHub e2e workflow passes on the PR's final head (`gh workflow run e2e --ref <branch>`), one run at a time. Only PR 14, the top of the stack (P6). |

## Follow-ups

- Posting and read-back through the Pinterest API once Trial access is approved (spec, *Out of
  scope*; technical design, *When the API arrives*).
- A Kie fallback for AI scenes, if the Kittl budget proves too small.
- **Remake batch…** (a note and must-include listings for rebuilding a week), removed from the
  prototype in round 6 and possibly wanted later.
- Delete the `feat/pinterest-pin-prototypes` and `feat/pinterest-pin-prototypes-1` branches once
  the stack merges.
