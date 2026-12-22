# Customizable designs launch checklist

Written 2026-12-03 for plan PR 20. No automated test places a real order (plan P4), so
before launch the seller and an agent walk one real test order through the whole loop,
on the machine that runs the app. Tick each item, and write down anything that differs
from what it says, with the date.

The items come from the plan's PR 20 section (including what PRs 16 and 17 added to it),
from the plan's *Follow-ups*, and from what PRs 9 and 15 left unchecked.

## Before the test order

- [ ] **The real extension replaced the skeleton.** The skeleton build (`b09d4354`)
  stays in the seller's Chrome until this stack merges. After the merge, the app's
  start-up build installs the real extension into the same folder. The popup shows the
  app's version, and **Test connection** passes.
- [x] **Printify order submission is still Manual** in the store's settings (Settings →
  Order settings → Order submission). No API reads it, and automatic approval sends API
  orders to production.
  - 2026-12-03, checked read-only in the Printify dashboard: the orders page shows
    "Approval: Manual", "Routing: Disabled" (so Printify Choice won't reroute) and
    "Delayed orders: Manual".
- [ ] **Custom designs settings** on the Admin page (Settings → Custom designs):
  - T3 project names the workspace's T3 project, and **T3 project setup** beside it reads
    Ready. If it lists what's missing, **Set up** writes the skill link, the design runs
    note and the project's `.claude/settings.json` env (technical design, *The T3 project's
    setup*); anything it can't fix stays listed;
  - Design runs at once is **set to 1**. It ships at 10, the technical design's default
    (plan P9); raise it again only once parallel T3 runs are shown to work (spike 10
    follow-up);
  - the provider order, reply and print-anyway hours, free revisions and the extra
    revision price (USD 5.50 by default, quoted to the buyer in US dollars) are what the
    seller wants to state;
  - each buyer message reads right in the Buyer messages list.
- [ ] **The design agent's T3 runtime.** The workspace's T3 project finds the
  `custom-order-design` skill, and a run can call its helper:
  `uv run --project <repo> python <repo>/.claude/skills/custom-order-design/kie_designs.py --help`
  from the workspace. Write down how the project finds the skill (a link, a copy, or a
  setting).
  - 2026-12-03, the local real-T3 e2e run (`E2E_REAL_T3=1`, throwaway project): a
    `.claude/skills` directory junction to the repo's skills is found. The skill then
    reads REPO as the workspace (the folder holding the `.claude` it sees), where
    `uv run --project` fails, so the project also needs a note naming the repo; the run
    used a `CLAUDE.md` line. Neither `etsy-listings` nor `t3` is on a T3 session's PATH on
    this machine, and the design CLI defaults to `localhost:8000`: the run set `PATH`,
    `ETSY_LISTINGS_SERVER` and `KIE_*` in the project's `.claude/settings.json` `env`,
    which T3's Claude sessions honour. With that, real photo-check, generate and classify
    runs (Claude Sonnet 5.5) finished in 32, 51 and 24 s.
  - 2026-12-03, PR 27: Admin → Custom designs → **Set up** now writes all of this: the
    `.claude/skills/custom-order-design` junction, the repo note in the workspace's
    `AGENTS.md` (imported by `CLAUDE.md`, which is what Claude sessions read), and
    `PATH` and `ETSY_LISTINGS_SERVER` in `.claude/settings.json`. The skill reads REPO
    from that note. The real-T3 e2e builds its project with the same writer.
  - 2026-12-04: REPO and the server now come from each run's brief, naming the checkout
    and server that started the run, so a branch's server uses the branch's code. Set up
    no longer writes a checkout path into `AGENTS.md`, nor `etsy-listings` or
    `ETSY_LISTINGS_SERVER` into `.claude/settings.json`.
- [ ] **Kittl from the design agent.** On the real test order, the T3 agent session can
  reach Kittl's MCP tools: the run's log shows the provider order with Kittl's credits a
  day (from `kittl-list-teams` and `kittl-get-token-balance`), not "Kittl's balance
  couldn't be read", and a Kittl generation runs through `kittl-upload-image` and
  `kittl-generate-media`.
- [ ] **The unattended runtime mode** (spike 10 follow-up): which T3 runtime mode runs a
  design agent without the seller watching, and without full access. Write down the mode
  and where it is set.
- [ ] A custom listing is deployed and active, with one photo question and at least one
  proof, on a T-shirt garment profile (other products: issue #303).
- [ ] **The extension's new host permission.** The build adds `https://i.etsystatic.com/*`
  so the service worker can download buyers' photos. After the update, Chrome shows the
  extension enabled (an unpacked extension takes a new host permission without a prompt;
  check it did).

## The test order

1. [ ] **Intake.** Buy the listing with a real photo. Within an hour (or **Sync orders**)
   the order appears on Custom orders, with the photo and the answers matched to the
   questions.
2. [ ] **Photo check.** The photo check run starts, crops to the subject and passes, or
   asks for a clearer photo with a reason the seller agrees with.
   - [ ] **Check photo-attachment capture on a real conversation.** Etsy's attachment
     markup has never been seen on a real page; the extension reads it from synthetic
     fixtures (`SEL.attachmentImage`, `SEL.attachmentLink` in `etsy/selectors.ts`). Have
     the buyer send a photo in Messages while the order needs a clearer photo: the photo
     reaches the order (the timeline shows it and the one it replaced), the photo check
     runs again, and generation follows. Note whether the URL the extension took is the
     full-size file or a thumbnail, and fix the selectors if Etsy's markup differs.
3. [ ] **A design run.** The generate run adds one version per proof.
   - This is the first real generation: the prompt template has never run against Kie
     (PR 9). Check each version against the listing's brief and the skill's generic rules.
   - GPT Image 2's Kie values (model id, sizes, prices) were checked against
     docs.kie.ai only. If a proof uses it, compare the run's spend in the timeline with
     Kie's billing.
4. [ ] **The proof through the extension.** **Send proof** on the Next card opens the
   Etsy conversation; **Insert proof** attaches the design and the mockup and fills the
   reply box; the seller presses Etsy's Send; the order moves to Proof sent.
   - In the real-page check (PR 15), the panel, Insert proof, Undo and the hand-off
     through the order drawer's message-date link all worked.
   - Never exercised on the live page: the popup, **Check now**, the hourly check and
     Mark Unread. Exercise each once here.
   - [ ] **Send an approved message from the timeline** (ADR-0080). On a test order with
     the extension online, press **Send** on the drafted message at the timeline's end;
     within a minute a background tab opens the conversation, attaches any proof images,
     presses Send and closes, and the entry shows *Sent*. Then a ship-by date with
     **Move date and send**. Then a first message, on an order with no conversation yet: the
     tab opens the order's drawer, where *Message buyer* opens a reply box (seen 2026-12-21).
     Check what the drawer shows once Send is pressed, which nobody has seen: the box should
     go, the entry show *Sent*, and the conversation's next read place the message.
5. [ ] **A change request and a revision.** The buyer asks for a change. The reply is
   captured, classified as changes, and an edit run adds a revised version. Send the
   revised proof.
   - On a test order, the third change request (the first past the two free revisions)
     still runs an edit, and its proof's message says it comes at no additional cost,
     but further revisions will cost extra. The fourth goes to Extra revision requested:
     Reply with price fills the extra revision price message ("$5.50"). Create the custom
     order in the conversation (about NOK 55, free shipping), pay it as the buyer, then
     Make it anyway runs the edit on the stored change notes (design.md, *Revision
     limits*).
6. [ ] **Approval.** The buyer approves. The order moves to approved, then to finishing,
   both shown as Preparing print.
7. [ ] **The print file**, made on the machine that runs the app. If it fails its checks,
   try each of Supply a print file, Fix with an agent and Print anyway once on a test
   order, and check the timeline records the override. The upscaler needs a
   working Vulkan GPU and has no CPU mode, so without one every print file blocks (PR 16,
   [upscaler-spike.md](upscaler-spike.md)). The seller's RTX 3070 works, at about 20 s
   per design. `print/print.png` passes the print gates.
   - 2026-12-03: the local real-T3 e2e run upscaled with the pinned Real-ESRGAN on the
     RTX 3070 and its print file passed the checks, within one `print_files` tick (≤70 s).
8. [ ] **The Printify order on hold, approved, shipped** (PR 17):
   - Printify accepts the order with no `email` or `phone` in `address_to`, since Etsy
     gives no buyer email;
   - the upload's `preview_url` works as the print area's URL, and the plain URL form
     prints the file (the garment profile's print area, 4500x5400 for the T-shirt front)
     at the expected size and place;
   - the order names the garment profile's provider, and Printify Choice doesn't
     reroute it;
   - [x] **Approve in Printify** opens the store's order list showing this order.
     2026-12-03: `https://printify.com/app/store/28877318/orders/1?sort=-created_at&searchKey=28877318.7`
     filters the list to exactly the e2e test order (#9052516019, Printify order
     28877318.7, Cancelled, USD 0.00);
   - the statuses pending → on-hold → in-production → fulfilled arrive as the job reads
     them, and `delivered_at` fills so the order closes.
   - 2026-12-03, the custom deploy e2e's one real order (6b1132a4d9c20cb6c40663dd, to
     "etsy-listings e2e -- cancel", cancelled): Printify accepted it with no email or
     phone and the upload's URL, on the profile's provider; it read `pending`, then
     `cost-calculation`, then `on-hold`. The app now treats `cost-calculation` like
     `pending`.
9. [ ] **Tracking on Etsy**, with the carrier Etsy shows. The carrier map's names
   (`UPS`, `USPS`, `FedEx`, `DHL`) come from Etsy's `getShippingCarriers` list (below);
   this first real shipment shows how Etsy displays them (PR 17).
   - [x] **Carrier names against `getShippingCarriers`.** 2026-12-03, custom deploy e2e
     run 47094133516 (read-only): Etsy lists `DHL`, `FedEx`, `UPS`, `USPS` and `uShip`
     from the US, and no `DHL eCommerce`. The map now sends Printify's DHL eCommerce and
     DHL Global Mail codes as `DHL`; every other name matched. The e2e checks the map
     against the list on each run. Still to see on this order: which carrier Etsy shows.
   - [ ] **Tracking pushed twice?** The store's "Tracking notifications" setting is
     **Automatic** (2026-12-03, Printify dashboard). On this order, check whether
     Printify also pushes tracking to the Etsy receipt for an API order whose
     `external_id` is the receipt id. If it does, Etsy gets tracking twice, from Printify
     and from the app, and one of them has to stop.
10. [ ] **Cancel and refund** the test order on Etsy once it has done its job. If it is
    still on hold in Printify, the app cancels it there.

## Retention, 90 days after delivery or cancellation

The `retention` job deletes the order's `photo/`, `versions/` and `proofs/` and the
one-off product Printify made for the order. It keeps `order.json`, `events.jsonl`, the
run records and `print/print.png`, and asks the next backup to rewrite the deleted
folders out of every snapshot before its prune (technical design, *Retention and
backups*; ADR-0063).

- [ ] **The Printify product deletion recheck** (due 2026-12-03, plan *Follow-ups*;
  spike 3 findings, *Side effect: a product per order*). Every API order adds an
  unpublished product to the Etsy shop's product list, and nobody has tried whether
  deleting it affects the order. Delete the spike order's product after cancelling the
  order, and watch the order and the next Etsy sync. Until then the retention step stays
  as designed. If deleting breaks the order or the sync, the step changes: keep the
  product, or delete it at another point.
  - 2026-12-03: the e2e order's product was deleted while the order was still being
    costed; the order still reached `on-hold` and cancelled normally. The next Etsy sync
    was not watched.
  - 2026-12-03, Printify dashboard, read-only: the store synced with Etsy at 11:08, after
    that product was deleted. The cancelled order still lists normally and nothing
    looked broken. Left unticked: a real, non-cancelled order hasn't been through it.
- [ ] **The first rewrite against the real repository.** A restic test on a temporary
  repository on Windows shows the relative patterns (`orders/<receipt>/photo` and so
  on) take the files out of every snapshot. After the first real retention run, the
  backup history shows the next run succeeded, and a restore of an older snapshot has
  no `photo/` folder for that order.
- [ ] **Orders with no delivery report** close 60 days after their last shipment, with
  a timeline line, and are cleared 90 days after that. Confirm the seller agrees with the
  60 days.
- [x] **Cancelled orders.** A cancelled order never delivers, so its 90 days start at
  cancellation; its Printify product goes once fulfilment has cancelled the Printify order.
  - 2026-12-03: the seller agreed; design.md, *Data retention*, records it.

## Still to agree (plan *Follow-ups*)

- [x] **Statuses:** the status names, folding the print-file step into Generating, and
  what a third change request does.
  - 2026-12-03: agreed and built in PR 28. The names stay; the print-file step is its own
    status, Preparing print (Waiting); the first change request past the free revisions
    is still made, and later ones go to Extra revision requested (design.md, *Revision
    limits*).
- [ ] **Raising `design_runs.max_concurrent`** above 1, after the spike-10 follow-up
  shows parallel T3 runs work.
- [ ] **Moving the backup coordinator's loop onto the scheduler**, a later cleanup.
