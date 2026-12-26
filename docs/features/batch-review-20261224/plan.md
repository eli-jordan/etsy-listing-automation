# Reviewing a batch implementation plan

Written 2026-12-24 from the [spec](spec.md), the [interactions document](interactions.md) and the
[technical design](technical-design.md). Status: built. The seller tried the
review on three real batches and had PRs 0–10e landed on 2026-12-26, then said yes to C7, which is PR 11.
This plan owns the delivery sequence:

- **spec.md** owns what the feature does, the acceptance criteria A1–A22, the speed limits R1–R8 and
  the choices C1–C7 the seller still has to confirm;
- **interactions.md** owns UI behaviour, and its *What to copy and what not to* says which mockup code
  to lift;
- **technical-design.md** owns how it is built, tested and measured.

Cite their sections rather than restating them.

The UI mockup is the marver scene
[`src/ui/design/scenes/batch-review/`](../../../src/ui/design/scenes/batch-review/), with screenshots in
[mockups/](mockups/).

## Decisions

| Id | Decision |
|---|---|
| P0 | Every delegate, builder and finisher, runs on `claudeAgent` `claude-opus-5-6` with `effort: high`, whatever the PR's difficulty. This replaces the implement-stack skill's model table. There is no fallback: when Claude has no headroom, hold the launch, tell the seller when it resets, and wait. It is carried over from the last stack. The seller was asked about it and started the stack without changing it. |
| P1 | The seller was asked about C1–C7 and started the stack without changing any, so it is built as the spec is written. PR 11 waited for a yes to C7, which came on 2026-12-26. |
| P2 | The server comes first (PRs 1a, 1b, 2a and 2b), then the laptop, then the phone. The review can be reached by its address from PR 3b. The batch page's button comes when that layout is complete: PR 8 for the laptop, PR 9 for the phone. |
| P3 | Until PR 8, *Finish* and *Approve and finish* go to the batch page. |
| P4 | Speed is an exit condition, not a follow-up. A PR that misses a limit it owns isn't finished. If a limit can't be met, the delegate reports the measurement and the reason, and the seller decides. Nobody raises a limit. |
| P5 | Speed runs happen one at a time with no other suite running. The orchestrator says when a finisher may take its turn. |
| P6 | Each UI PR's report has screenshots beside the mockup's at 1440 x 900, 1280 x 720 and a phone (390 x 844), from the simulator on the seeded batch. The finisher looks at them before reporting. |
| P7 | No PR touches the deploy engine, so the GitHub e2e workflow runs once, on the top of the stack (G4). If it fails, bisect down the stack. |
| P8 | No delegate uses the live workspace, port 8000, real Etsy, Printify, Kie or Kittl, or starts a T3 thread. The simulator runs on a copy of the seeded workspace and its own port. |
| P9 | The seller tries the finished stack on the simulator, on a laptop and a phone, before it merges. The simulator's copy of a workspace brings its batches along, so they can use one of their own. |
| P10 | One rule, one place: which listings are waiting, what the main button says and what the last screen offers all come from `reviewRules.ts`. The phone PR adds a layout and no rules of its own. |

## Delivery sequence

The PRs stack in this order.

| PR | Title | Difficulty |
|---|---|---|
| 0 | Stack base: docs, mockup and today's speed | — |
| 1a | Draw a new batch's pictures before anyone opens them | standard |
| 1b | A whole batch in one answer | standard |
| 2a | Flag an image while reviewing a batch | standard |
| 2b | Setup answers and words while reviewing a batch | standard |
| 3a | Room for a page that takes the whole window, and the review's sizes | hard |
| 3b | The review page on a laptop: every image, the title and the lead | hard |
| 3c | The next listing ready before it is asked for | hard |
| 4a | The rules of a batch review, and what it holds while it is decided | standard |
| 4b | Approve a listing of a batch and go on, by button or Enter | standard |
| 4c | Flag an image that is wrong, and see the whole batch | standard |
| 5a | Zoom every print of a listing at once | standard |
| 5b | A listing's video plays, and an image opens as large as the window | standard |
| 6a | Settle a price, description or garment that isn't the batch's | standard |
| 6b | Write a listing's title and lead where they stand | standard |
| 6c | Change a listing's tags in the review | standard |
| 7a | The editor leads back to the review that opened it | standard |
| 7b | Edit an image from the review and see it changed | standard |
| 8a | The rules of a batch review's last screen | standard |
| 8b | The last screen of a batch review, with a card for each listing held back | standard |
| 8c | Send a reviewed batch, and open the review from the batch page | standard |
| 9a | The batch review's parts, ready for a phone's layout | standard |
| 9b | Review a listing on a phone, approved once its images were seen | hard |
| 9c | The batch, the tags and one image over a phone's review | standard |
| 9d | Finish a batch review on a phone, and open it from the batch page | standard |
| 9e | A phone's way back from the editor, and its review tested by touch | standard |
| 10 | The last speed check, and the guides | standard |
| 10b | A listing without a title is reviewed in its turn | standard |
| 10c | A video every listing shares plays in the review | mechanical |
| 10d | Small colours and large photos | standard |
| 10e | What each part of the setup is, and the way to change it | standard |
| 11 | One word: approved | mechanical |
| 12 | *Edit* opens ready to move the print | standard |

Size: under about 1,000 changed lines per PR, not counting regenerated OpenAPI and client files,
lockfiles and screenshots. A PR that can't fit splits at a seam the orchestrator agrees.

A test that an *Exit when* names is seen failing before it passes.

### PR 0 — Stack base: docs, mockup and today's speed

Not implemented by a delegate. The orchestrator does it from the worktree the design was made in
(`t3-0067ffee-6cd9a5067d85872e`, branch `t3/batch-listing-review-design`), where the documents and the
mockup are uncommitted.

Scope:

- A commit with this folder and its row in `docs/README.md`.
- A commit with the mockup, under `src/ui/design/`: `scenes/batch-review/`,
  `scenes/batch-review-counter/`, `assets/batch-review/` and `boards/batch-review.json`.
- A commit with the earlier rounds, `batch-review-v1` to `-v16`, and `boards/archive.json` and
  `manifest.json`, as the repository keeps them for other scenes.
- `speed-baseline.md` in this folder: `pytest -m speed` on this commit, with the machine and the date.

Exit when: the PR is open, G3 passes on it, `npm run test:design` passes, and `npx marver dev` shows the
board. The stack base is this branch's last commit.

### PR 1 — A whole batch in one answer

Split for size into two PRs. **1a** has the seeded batch, the warmer's callers in the routes that
confirm a batch and retry a row, and a faster read of picture versions. **1b** has the review's answer,
the warmer's caller in it, room for a full batch in the scene cache, and R5. Between them they cover
everything below.

Spec: *Opening and leaving*, *Setup questions* (what differs), *What can't go to Etsy yet*. Technical
design: *The review's one answer*, *Setup*, *Pictures ready before they are asked for*. Meets A1, A2
and A3.

Start from: `_batch_detail` in `server/api/batches.py`, `read_listing` and `pricing_summary` in
`core/application/listing_reads.py`, `core/application/picture_versions.py`, `scene_size` in
`core/layers/context.py`, `core/application/scene_warming.py`.

Scope:

- `GET /api/batches/{batch_id}/review` with everything in the technical design's sketch except `flags`,
  and each setup part `same` or `open`.
- Kinds, print boxes, blocking issues and picture versions for each listing, from one gathering of
  facts.
- The warmer's two new callers.
- `tests/support/batch_review.py`: a workspace with a batch of ten listings like the mockup's, one
  with another price, two still drafting when asked for, and a variant with 25 listings of 20 images.
  `python -m tests.support.batch_review <dir>` writes it, for the simulator and for screenshots.
- R5 in the speed check.

Exit when:

- Server tests: the order of the rows; drafting, failed and deleted rows left out and counted; kinds
  with a variation template, with a colour template and no variation template, with neither, and with a
  shared video; a listing file that can't be read beside ones that can; a batch that doesn't exist.
- Print boxes match where the artwork is in the rendered scene, for a default and a moved position
  and a turned box, and are null for the cases the design names.
- Changing the listing template after the batch was made changes nothing in the answer.
- Counted: one gathering of facts for 25 listings, and no call to Etsy.
- After confirming a batch and waiting for the warmer, asking for each image composes nothing.
- R5 passes. G1 and G3 pass.

### PR 2 — Flags, setup answers and words on a batch row

Split for size into two PRs. **2a** has what a batch row remembers, `PUT …/flags`, and the *Flagged*
chip. **2b** has `PUT …/setup` and `PUT …/words`, and gives the laptop's chip the phone's amber, on one
line with *Mark reviewed*. Between them they cover everything below.

Spec: *Flags*, *Setup questions*, *Title and lead*, *Tags*. Technical design: *What a batch row
remembers*, *Flags against the gallery*, *Setup*, *The review's one answer* (the writes). Meets A4, A5
and A6, and A14 on the server.

Start from: `BatchRow` and `BatchStore` in `core/batches/records.py`, `mark_reviewed` and
`set_batch_section` in `core/application/batch_workflow.py`, `core/application/listing_edits.py`,
`tests/core/unit/test_batch_store.py`, `tests/core/behaviour/test_deploy_marks_reviewed.py`.

Scope:

- `flags` and `setup` on the row, the store's rules, and `flags` and `kept` in the review's answer.
- `PUT …/flags`, `PUT …/setup` and `PUT …/words`.
- `flagged` on `BatchRowDetail`, and the *Flagged* chip on the batch page and its phone card. Until
  PR 8 the chip opens nothing.

Exit when:

- Store tests: every row of the design's table; a row saved before this PR loads; a listing renamed
  with a flag on it keeps it; two writes to one batch at once both land.
- Server tests: flag, change the picture by position, by layers and by a new design, and it reads
  changed; reorder the gallery and it stays; remove the image and it goes; a shared image and an unknown
  image are refused.
- For each part: *Use* writes exactly the frozen values, *Keep* leaves the file untouched byte for
  byte, `ask` puts back exactly what was there, and a part edited after *Keep* is open again. The lead
  and tags survive a *Use* of the description.
- A new lead leaves `ref` or `text` as it was. A title of 141 characters, a tag of 21 and a 14th tag are
  refused with the editor's words, and the file is untouched.
- `BatchDetail` doesn't carry the two new fields.
- G1, G2 and G3 pass.

### PR 3 — The review page on a laptop: every image, the title and the lead

Split for size into three PRs. **3a** has the shell's look for a page that takes the whole window, and
`useWall`. **3b** has the three addresses and the page itself, down to a failed image's *Retry*, and the
walk in a browser. **3c** has what is held ahead, so that going to the next listing makes no request, one
file for what every page loads, and the speed rows. Between them they cover everything below.

Spec: *Opening and leaving*, *Images*, *Setup* (the line), *Speed*. Interactions: *The header*, *The
first image and the wall*, *Sizes*, *Reading it without seeing it*, *States the mockup doesn't show*.
Technical design: *The page*, *Pictures ready before they are asked for*. Mockups: `laptop-listing`,
`laptop-image-clicked`, `laptop-back-to-first-image`, the four other window sizes. Meets A7 and A8.

Start from: `routes.tsx`, `shell/AppShell.tsx`, `shell/deferredPages.ts`, `everyPageLoads.test.ts`,
`media.ts`, `hooks/useHeldPictures.ts`, `pages/BatchSummaryPage.tsx`.

Scope:

- The three addresses, the `shell--whole` look, the page's own code, `reviewQuery`.
- The header with the strip, the count and the setup line, without questions.
- The first image, title and lead as text, the wall, shared images as links, `useWall`. The foot with
  *Full editor*, as a plain link for now, and an empty place for the button.
- ← → and Esc for images, J and K for listings. Pictures held ahead, loading, failing and *Retry*.
- The review query's reads: on coming back, and every five seconds while drafting.
- Windows from 701 to 939 px and phones show *The review needs a wider window for now*, until PR 9.
- R1, R2, R6, R7 and R8 in the speed check, by J.

Exit when:

- Unit tests of `useWall`'s sizes at the five window sizes for the fullest listing, the longest words,
  no colours, no photos and one image: everything fits, and every image is as large as the mockup's at
  that size, within 4 px.
- A browser test walks the ten listings at 1280 x 720 and 1440 x 900: nothing scrolls, and the first
  image, the wall and the foot have the same boxes on each.
- A reload stays on the listing. Back after five listings is the batch page. An unknown batch and an
  unknown row say so.
- A failed image shows *Retry* and loads on a press. The rest of the listing is there meanwhile.
- Counted: going to the next listing makes no request once the one before was open and quiet.
- The review's code isn't in what every page loads.
- R1, R2, R6, R7 and R8 pass. G1, G2 and G3 pass.

### PR 4 — Approve, flag and go on

Split for size into three PRs. **4a** has `reviewRules.ts` and the writes, which nothing on the page uses
yet. **4b** has the main button, Enter, the note and *Undo*, the 450 ms wait, and the listing Enter goes to
held ahead. **4c** has the flags, the marks and what waits under the count, the whole batch with the list
of keys, the tests in a browser, and the speed rows R1 by Enter and R3. Between them they cover everything
below.

Spec: *The main button*, *Flags*, *When something goes wrong*. Interactions: *The main button and what
stands beside it*, *Keys*, *The header* (marks, whole batch). Technical design: *State*. Mockups:
`laptop-after-approving`, `laptop-image-flagged`, `laptop-first-image-flagged`, `laptop-batch-of-25`.
Meets A9, A10, A13 and A15 for its keys, and A11 and A12 except what PRs 6 and 8 add.

Start from: `reviewRules.ts` is new. `useReceiptAction`'s `optimistic` for writes that show at once,
`useReview` in the mockup for the order of cases.

Scope:

- `reviewRules.ts` with every row of the spec's table, including the ones whose look comes in PR 6.
- The main button, Enter, the note and *Undo*, the 450 ms wait, the wait for images.
- Flags: on the first image, on the wall, F, the marks on the strip and the count.
- The whole batch with the list of keys, on a press of the count and on ?.
- Writes that show at once, go in order, and are put back when refused.
- R1 by Enter, and R3.

Exit when:

- `reviewRules` is tested against the spec's table row by row, with two rows applying at once for each
  neighbouring pair, and for *Next* going round, passing over and finishing.
- A browser test approves ten listings by Enter with one flagged, and lands on the batch page with nine
  approved and one flagged, on the server too.
- Enter held for two seconds approves one listing. Two presses 100 ms apart approve one.
- With the answer held back, the next listing, the tick and the count show at once. When it is then
  refused, the listing before is unapproved again, and the message names it.
- Flagging an approved listing unapproves it. Approving a flagged one from the editor takes the flag
  off here after coming back.
- No key works while a field has the focus, with Ctrl, Alt or ⌘, or under the whole batch.
- R1 and R3 pass. G1, G2 and G3 pass.

### PR 5 — Looking closer: zoom and the large view

Split for size into two PRs. **5a** has *Zoom all prints* and Z on the wall and the first image, the next
picture size, the listing's images held so that one pressed on the wall shows large at once, and R4. **5b**
has the video, and the large view with its keys. Between them they cover everything below.

Spec: *Images*. Interactions: *The large view*, *The first image and the wall* (zoom, video). Technical
design: *Pictures ready before they are asked for* (sizes). Mockups: `laptop-prints-zoomed`,
`laptop-large-view`. Meets A15 for its keys.

Scope:

- The large view with its row of images, arrows, *Flag*, *Zoom* and *Close*, for shared images too.
- *Zoom all prints* and Z, on the wall, the first image and the large view.
- Video playing at the left and in the large view.
- The next picture size when one is drawn larger than its pixels.
- R4.

Exit when:

- Zoomed, the print's centre is within 5% of the tile's centre for a print high, low and beside the
  middle, or the photo's edge is at the tile's edge.
- Zoom turns off with the listing. A picture that is changing size never shows an empty box.
- Space, Enter and Esc close the large view, focus goes back to what opened it, and the image looked at
  last is the one at the left.
- A shared image has no *Flag* and no *Edit*, and F does nothing on it.
- The video is muted, loops, and stops when it isn't on screen.
- R4 passes, and R1, R2 and R7 still do. G1, G2 and G3 pass.

### PR 6 — Title, lead, tags and the setup question

Split for size into three PRs. **6a** has the question in the button's place with 1 and 2, the pinned
part, *Undo* and asking again. **6b** has the title and the lead written in place, the buttons that send
the seller to write them, *Skip for now*, and the address that opens a listing with the cursor in one of
them. **6c** has the tags panel, names that tell *Use* from *Keep* when the prices are the same, and the
count's shorter words. Between them they cover everything below.

Spec: *Title and lead*, *Setup*, *Tags*, *Setup questions*, *What can't go to Etsy yet*. Interactions:
*Title and lead*, *The main button and what stands beside it*. Technical design: *State* (words),
*Setup*. Mockups: `laptop-price-differs`, `laptop-price-picked`, `laptop-tags`, `laptop-title-edited`,
`laptop-1280x720-price`, `laptop-1280x720-longest-words`. Meets A6, A11 and A14.

Scope:

- Title and lead edited in place, saved on Enter and on leaving, with the count and the refusals.
- The tags panel.
- The question in the button's place with 1 and 2, the pinned part, *Undo*, and asking again.
- *Write a title first*, *Write the lead first*, *Shorten the title first*, *Skip for now*, and the
  note for another blocking problem.

Exit when:

- A browser test changes a title and a lead and finds them in `listing.yaml`, with the description
  template untouched. Esc leaves the file as it was.
- With words not saved yet, J saves first and then goes on; with the cursor in the field it is a letter. A
  refused save stays on the listing with the reason, and closing the tab asks.
- The page's boxes don't move while a title goes from one line to three.
- *Use* and *Keep* for price and description, by press and by 1 and 2. Garment offers *Full editor*, and
  price then has no *Use*. Two open parts are asked one after the other, never by one press.
- A listing without a title can be written and approved without leaving, and *Skip for now* goes on.
- A refresh while a title is being typed doesn't change the text or move the cursor.
- R1, R2 and R6 still pass. G1, G2 and G3 pass.

### PR 7 — Edit an image and come back

Split for size into two PRs. **7a** has the editor's side: `?review=` and `?image=`, *Back to review*,
saving first by every way back, and the code moved to make room under R8. **7b** has *Edit* and *Image
changed* in the review, the editor opening at the image with a way back beside it, and the browser
tests of the round trip. Between them they cover everything below.

Spec: *Everything else*, *Flags* (changed). Interactions: *Edit, and coming back*. Technical design:
*Edit, and back*. Meets A16.

Start from: `pages/ListingEditorPage.tsx` (`?batch=`), `pages/editor/ImagesTab.tsx`,
`pages/editor/useImageEditorRoute.tsx`, `pages/editor/phone/phoneAddress.ts`.

Scope:

- `?review=` in the editor on a desktop and on a phone, and `?image=` on the Images tab.
- *Edit* on the first image and in the large view, and *Full editor* in the foot.
- Coming back to the listing and image, with the new picture.

Exit when:

- A browser test moves a print from the review with *Adjust position*, comes back, and sees the same
  image changed. The same with *Edit image*, where closing the image editor keeps the way back.
- On an emulated phone: from an image's page, on to the next image, then back to the review.
- The way back is there after a reload, after changing tab, and after a rename in the editor.
- A flagged image that was edited reads changed, and its listing is waiting again.
- An edit that can't be saved keeps the seller in the editor with the reason, as *Back to batch* does.
- *Back to batch* from the batch page works as before, by its existing tests unchanged.
- G1, G2 and G3 pass.

### PR 8 — The last screen, Send, and Review on the batch page

Split for size into three PRs. **8a** has the rules for the cards and the heading, the parts of a
listing the last screen shares, and an editor that keeps the image it was opened on while the pointer
goes to its tools. **8b** has the last screen with its cards and the approved listings, and *Finish*
going there. **8c** has *Send*, the batch page's *Review* and *Flagged* chip, and the browser test of
the whole walk. Between them they cover everything below.

Spec: *The last screen*, *Sending*, *Opening and leaving*. Interactions: *The last screen*, *The batch
page*. Technical design: *Sending*, *The batch page*. Mockups: the five `laptop-end-*`. Meets A12, A17,
A18 and A22.

Start from: `pages/batchDeploy/BatchDeployReviewedButton.tsx`, `pages/BatchSummaryPage.tsx`,
`Finished`, `ToFix` and `Send` in the mockup.

Scope:

- The last screen with a card for every state in the spec's table, and the approved listings.
- *Send*, its sentence, the batch's running deploy in its place, and drafting listings counted.
- *Finish* goes there, and coming back from *Edit* does when it was pressed there.
- *Review 7 listings* on the batch page on a laptop, and the *Flagged* chip opens its image in the
  review. *Deploy reviewed* steps back while listings are left.

Exit when:

- A browser test goes through the seeded batch from the batch page: approve, flag two images of one
  listing, keep a price, finish, edit one flagged image, take the other flag off, approve, send. It
  ends on today's deploy page with the ten listings in the plan.
- Vitest: a card for each state, for two flagged images with one changed, and for a flagged listing
  that also has an open question. Focus after a card goes.
- Enter never sends. A double press on *Approve and finish* doesn't send.
- *Send* counts only listings with something to deploy, says *drafts* only when all are new, and is
  disabled with its reason when there are none.
- With a deploy of the batch running, its status is there instead, and leads to it.
- Nothing else in the review starts a run, by a test that watches the requests of the whole walk.
- G1, G2 and G3 pass.

### PR 9 — The review on a phone

Split for size into five PRs. **9a** has the parts of the laptop's review that a phone needs too, and
the app's phone parts made ready for it. **9b** has a listing on a phone, with what was seen and what the
button brings up next. **9c** has the batch, the tags and one image over it. **9d** has the last screen,
and *Review* and *Flagged* on the batch's phone page. **9e** has the way back from the editor, the browser
tests by touch and the speed on a phone. Between them they cover everything below.

Spec: *On a phone*. Interactions: *On a phone*, *Sizes*, *The batch page*. Mockups: every `phone-*`.
Meets A19, and A9 to A18 on a phone where they apply.

Start from: `_Phone.tsx` in the mockup, `phone/PhoneSheet.tsx`, `phone/usePager.ts`,
`phone/useCarousel.ts`, `pages/batches/BatchGlass.tsx`, `tests/support/mobile.py`.

Scope:

- The phone layout for a listing and for the last screen, below 940 px and on a phone held sideways,
  on `reviewRules` as it is, with what was seen added to what the button asks.
- One image across the screen with a swipe, the batch and the tags as sheets.
- *Review* and the *Flagged* chip on the batch's phone page.
- PR 3's *needs a wider window* message goes.

Exit when:

- Browser tests at 360, 390 and 430 px, and on an iPhone in WebKit: nothing overflows sideways, and the
  main button is on screen, clear of the home bar, at every step.
- *Approve and next* comes only after every image that isn't shared was on screen, by the button, by
  scrolling and by swiping in the large image. A fast fling past images doesn't count those that hadn't
  loaded. A listing with one image goes straight to it, once its words were on the screen.
- The whole walk of PR 8's test, by touch, ending with an approved batch.
- The phone's back gesture closes an image or a sheet first, and then leaves the review.
- A field at the bottom of the screen stays in view over the keyboard, and the page doesn't zoom in.
- Held sideways and at 768 px wide it can be used to the end.
- At 940 px and wider the laptop layout's screenshots are the same as before this PR.
- R1 and R3 pass at a phone's size too. G1, G2 and G3 pass.

### PR 10 — The last speed check, and the guides

Spec: *Speed*, *What this changes in earlier documents*. Interactions: *Reading it without seeing it*.
Technical design: *Measuring*. Meets A20 and A21.

Scope:

- The `next listing` wait, and `docs/guides/performance-timings.md`.
- Every row R1 to R8 on the finished stack, and today's S rows, written beside PR 0's record in
  `speed-baseline.md`.
- A pass by keyboard and with the accessibility tree over both layouts, and what it finds.
- The passages the spec's *What this changes* names in the batch-creation documents,
  `docs/architecture.md`, and `src/ui/AGENTS.md` where the stack added something others should use (`shell--whole`,
  `useHeldPictures`' limit).
- `.claude/skills/verify-etsy-listings/features/batches.md`, and step 7 of
  `.claude/skills/etsy-listing-create/SKILL.md`: the report ends with the batch's review address.
- This plan's status.

Exit when:

- Every R row is inside its limit, and no S row is more than 10% over PR 0's record.
- A test goes from the batch page to *Send* on a laptop by keyboard alone.
- Every control has a name and a role, by the accessibility tree of each frame in the mockup.
- No link in `docs/` is broken by this stack.
- G1, G2 and G3 pass.

### PR 10b — A listing without a title is reviewed in its turn

Not in the plan when the stack began. A new batch has no titles, so trying PR 10 showed the review opening
on its last screen, with every listing set aside. Nothing but PR 11 stands on it, so it can be left out.

Spec: *Words*, *The main button*, *What can't go to Etsy yet*. Technical design: *State*. Meets A12 as it
reads now.

Scope:

- A listing that only lacks its title or lead, or whose title is too long, is waiting. The rule stays in
  `reviewRules.ts` (P10).
- *Skip for now* passes it over for this visit.
- *Write the words* in `.claude/skills/verify-etsy-listings/features/batches.md`.

Exit when:

- A test each: a batch without titles; one listing without a title among nine others, at the start, in the
  middle and last; with a flag, another blocking problem or another price as well; skipped, and then
  written, flagged or the last one; written and approved at once; and all of it on a phone.
- G1, G2 and G3 pass, and every R row is inside its limit.

### PRs 10c to 10e — What the seller's own batches showed

Not in the plan when the stack began. The seller tried the review on three of their own batches.

- **10c.** The video every listing shares was drawn as a picture, and long names of shared images pushed
  *Zoom all prints* out of its row.
- **10d.** Colours were as large as photos, and larger in a low window. Spec: *Images*. Interactions:
  *Sizes*.
- **10e.** The setup line was cut off and didn't say which file a part comes from. Spec: *Setup*.
  Interactions: *The header*.

Exit when:

- 10c: the video plays at the left, in the large view and on a phone.
- 10d: a unit test has a colour under half a photo at the five window sizes, and every listing still fits
  the window.
- 10e: no part is cut on the seller's batches from 1280 px, and each opens the editor where it is chosen.
- G1, G2 and G3 pass.

### PR 11 — One word: approved

Spec: C7. Only with the seller's yes (P1). Nothing stands on it, so it can be left out.

Scope:

- *Mark reviewed*, *Mark needs review*, *Reviewed*, *Deploy reviewed*, *3 of 10 reviewed* and *Unreview*
  become *Approve*, *Take approval back*, *Approved*, *Deploy approved*, *3 of 10 approved* and *Take
  back*. They are on the batch page, its phone page, the Batches list, the editor, and the deploy
  page when it shows a batch.
- The stored `reviewed`, the address `…/reviewed` and the code's own names stay.
- *Review* as the name of a deploy's own check (*Review batch changes*) stays. Its messages no longer
  say *reviewed*.
- The seller also asked for the first image's two arrow buttons to go. They covered the colour name
  that some photos print at their bottom left.
- The guides, the verify skill's feature files and the tests that name the old words.

Exit when:

- No old word is on a page, by a search of the words above in `src/ui/src` outside names in code.
- No behaviour changes but the arrow buttons: every other edit to a test is a word.
- G1, G2, G3 and G4 pass.

If PR 11 is left out, G4 runs on the last PR before it.

### PR 12 — Edit opens ready to move the print

Not in the plan when the stack began. The seller asked how *Edit* on an image differs from *Full
editor*, and said yes to opening it with *Adjust position* on. Interactions: *Edit, and coming back*.

Exit when:

- A test each: on for the image that was opened, off for every other, off after a reload, and waiting
  for a template that is being prepared.
- The buttons under the picture stay where they are when a print is moved, at 1280 and 1440 px, for a
  template with several colours too.
- G1, G2 and G3 pass.

## Shared gates

| Id | Gate |
|---|---|
| G1 | `uv run poe check` passes (with `PYTEST_XDIST_AUTO_NUM_WORKERS=4` and `env -u ETSY_LISTINGS_ROOT`); only one full suite on the machine at a time. |
| G2 | `uv run pytest -m browser` passes, after `npm run build` in `src/ui` (`poe check` doesn't build `src/ui/dist`). |
| G3 | CI is green on the PR's final head. |
| G4 | The GitHub e2e workflow passes on the PR's final head (`gh workflow run e2e --ref <branch>`), one run at a time. Only the top of the stack (P7). |

"R*n* passes" means `env -u ETSY_LISTINGS_ROOT uv run pytest -m speed`, after `npm run build`, with
nothing else running (P5), and the table goes in the PR's description.

Put in every brief:

- Don't end a turn while a check runs in the background. The orchestrator watches CI and e2e.
- Prefix every `pytest`, `poe` and `etsy-listings` command with `env -u ETSY_LISTINGS_ROOT`, and never
  run `pytest -m e2e` on this machine.
- The mockup runs with `npx marver dev` in `src/ui`. Read its code, don't import it. Remove
  `src/ui/.claude/` if marver makes it.
- Screenshots: from PR 1a on, `uv run python -m tests.support.batch_review <dir>` writes the seeded
  workspace, and `etsy-listings simulator --root <dir> --workspace <dir>-sim --port <port> --static`
  serves a copy of it. The copy keeps batches (`_KEPT_STATE_TABLES` in
  `core/application/simulator/workspace_copy.py`).
- Comments and commits carry no names or details from the seller's shop. The repository is public.

## After the stack

- The seller tries it on the simulator (P9), then merges.
- A week later, look at the `next listing` wait and the review's usable time on the seller's own
  computer and phone, and ask what still sends them to the full editor.
