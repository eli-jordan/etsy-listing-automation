# Customizable designs interactions and prototype reference

Status: design approved 2026-12-02. This document records the behaviour a
screenshot cannot explain and points to the prototype code an implementation
agent can copy. The [design](design.md) owns the requirements: the order
lifecycle, the design agent, the proof flow, the Chrome extension and
fulfilment. Where this document and the design disagree, the design wins and
this document is corrected. The status list is still a proposal (see
[Order statuses](#order-statuses)).

The source is the **Customizable Designs** board, built from
[`src/ui/design/scenes/custom-orders/`](../../../src/ui/design/scenes/custom-orders/)
and [`src/ui/design/scenes/etsy-extension/`](../../../src/ui/design/scenes/etsy-extension/).
Run `npx marver dev` from `src/ui`, open the printed URL and select the board.
It holds four clickable frames. Each plays its whole flow by itself, so click
it like the app; play mode is not needed.

| Frame | Plays |
|---|---|
| **Custom designs · desktop** (1280 × 800) | Custom orders → an order → the Etsy extension and back; Listings → the Customisation tab |
| **Custom designs · phone** (390 × 844) | The same app flow on a phone held upright |
| **Custom designs · phone landscape** (844 × 390) | The same app flow on a phone on its side |
| **Etsy extension** (1280 × 800) | The assist panel on Etsy in Chrome, starting on Hannah's conversation |

The fifth frame, **Order statuses**, is the status proposal, not a screen.
Earlier rounds are the `custom-orders-vN` and `etsy-extension-vN` bands on the
Archive board. They are history, not implementation targets.

Screenshots below were captured from the prototype on 2026-12-02 in the light
theme, at the frame sizes above, scale 1. Every buyer, order, receipt number,
price and date in them is a fixture. Pet photos are Wikimedia Commons images
(CC BY-SA) and the designs come from spike 7.

## Where the prototype implements each element

| Element | Prototype implementation | Useful parts to copy |
|---|---|---|
| Sidebar with Custom orders | [`_Shell.tsx`](../../../src/ui/design/scenes/custom-orders/_Shell.tsx) | The nav item, its count badge and the phone tab label **Orders**. Fold it into the real `AppShell`. |
| Custom orders page | [`_screen-orders.tsx`](../../../src/ui/design/scenes/custom-orders/_screen-orders.tsx), [`_screen-orders-phone.tsx`](../../../src/ui/design/scenes/custom-orders/_screen-orders-phone.tsx) | The grouped table, already in the app's `listings` table classes. The phone list and its filter chips. |
| Statuses | `OrderState`, `STATE_LABEL`, `NEEDS_YOU`, `WAITING` in [`_fixtures.ts`](../../../src/ui/design/scenes/custom-orders/_fixtures.ts); `StateTag` in [`_parts.tsx`](../../../src/ui/design/scenes/custom-orders/_parts.tsx) | The labels, groups and tag tones. |
| Order page data | `Detail`, `Event`, `Version` and the seven fixtures in [`_order.ts`](../../../src/ui/design/scenes/custom-orders/_order.ts) | The shape of the timeline events, versions and Next card copy per status. |
| Order page | [`_screen-order.tsx`](../../../src/ui/design/scenes/custom-orders/_screen-order.tsx), [`_screen-order-phone.tsx`](../../../src/ui/design/scenes/custom-orders/_screen-order-phone.tsx) | The layout only. The parts live in `_tools.tsx`. |
| Order parts | [`_tools.tsx`](../../../src/ui/design/scenes/custom-orders/_tools.tsx) | `OrderHead`, `Stepper`, `NextStep`, `DesignStage`, `BuyerPanel`, `TimelinePanel`, `Timeline`, `ToolDialog`, `DesignTool`, `MockupTool`. `useOrderPage` holds the page state. |
| Order styles | [`_order.css`](../../../src/ui/design/scenes/custom-orders/_order.css), [`_phone.css`](../../../src/ui/design/scenes/custom-orders/_phone.css) | `ox-` (shared parts), `oxd-` (desktop layout and dialogs), phone rules. |
| Mockup picker | [`design/components/_MockupPicker.tsx`](../../../src/ui/design/components/_MockupPicker.tsx) | `MockupPicker` (listing and order modes) and `MockupComposite`. It uses the app's locator classes and `LabelSearch`, and the template-positions stage for Adjust position. |
| Listings page | [`_listings.tsx`](../../../src/ui/design/scenes/custom-orders/_listings.tsx) | The Kind filter, the Custom tag, the orders link and the New listing menu. |
| Customisation tab | [`_screen-custom-listing.tsx`](../../../src/ui/design/scenes/custom-orders/_screen-custom-listing.tsx), [`_screen-custom-listing-phone.tsx`](../../../src/ui/design/scenes/custom-orders/_screen-custom-listing-phone.tsx) | The Inputs / Outputs layout and the samples panel. |
| Customisation parts | [`listing/_parts.tsx`](../../../src/ui/design/scenes/custom-orders/listing/_parts.tsx), [`listing/_setup.tsx`](../../../src/ui/design/scenes/custom-orders/listing/_setup.tsx), [`listing/_le.css`](../../../src/ui/design/scenes/custom-orders/listing/_le.css) | The question editor, style reference and brief, `ProofsPerOrder`, `RunBar`, `SampleStrip`, `SampleDetail`, `SampleForm`, `lightboxItems`. `SetupProvider` shares one state so the sample form always asks the current questions. |
| Sample data | [`listing/_data.ts`](../../../src/ui/design/scenes/custom-orders/listing/_data.ts) | `Sample` (answers keyed by question id, proofs per model). |
| Etsy extension | [`etsy-extension/_parts.tsx`](../../../src/ui/design/scenes/etsy-extension/_parts.tsx) and the `_screen-*.tsx` files | The assist panel, the inbox, the popup. `BrowserChrome` and `EtsyPage` only fake Chrome and Etsy. |
| Prototype router | [`_app.tsx`](../../../src/ui/design/scenes/custom-orders/_app.tsx) | **Do not copy.** It swaps screens on `data-route` clicks and turns on the phone landscape styles in the canvas. |
| Prototype strip | `StatePicker` in `_tools.tsx` | **Do not copy.** It switches the order shown so one frame can show every status. |

## Prototype map

```
Sidebar › Custom orders ──► Custom orders page
Custom orders page
  any row ──► order page for that order
  Sync orders ──► (fetch now; no screen change)
Order page
  ← Custom orders ──► Custom orders page
  Edit on the design ──► Design editor dialog
  Edit on the mockup ──► Mockup dialog
  Next card main button ──► Etsy conversation (extension), Printify or tracking
  Etsy (timeline bar) ──► the order's Etsy conversation
  Open agent session ──► the order's T3 thread (once it has one)
  listing name ──► Customisation tab
Etsy extension (proof ready)
  Insert proof ──► proof inserted ──► Send ──► Custom orders page
  Change in app ──► order page
  inbox row ──► that buyer's conversation
  toolbar icon ──► popup ──► Open app ──► Custom orders page
Etsy extension (reply captured)
  Open order in app ──► order page for that order
Sidebar › Listings ──► Listings page
  a custom listing's name ──► Customisation tab
  N orders link ──► Custom orders page
  + New listing ──► editor ──► Designed per order ──► summary card ──► Customisation tab
```

## Custom orders page

![Custom orders page](screenshots/custom-orders.png)

The page lists orders on custom listings only, so the nav item and heading read
**Custom orders**. The head shows when the app last synced with Etsy, and
**Sync orders** fetches new orders and replies now. The hourly sync runs
either way.

When the last 3 syncs in a row failed, a banner under the head gives the last
error and **Sync now**. The Dashboard shows the same banner. It clears on the
next sync that works.

Orders sit in three groups: **Needs you**, **Waiting** and **Done** (shipped
this week). The nav badge counts Needs you.

| Column | Content |
|---|---|
| Order | The buyer's photo, the receipt number, the buyer and when they ordered. |
| Listing | The listing and the ordered colour and size. |
| Status | `StateTag`. |
| Next | One short line on what is next, for example "Revision 1 ready · greener eyes". |
| Ship by | The order's ship-by date. |

There is no action column. The whole row opens the order, and the order page's
Next card carries the action. Search matches order, buyer and pet. **Listing**
filters to one custom listing.

**Phone.** One card per order, with search and filters behind one button (see the
follow-ups spec's *Phone list*). **Orders** and **Follow-ups** are the page's
title, and the round Sync button beside them says how long ago it last ran.

![Custom orders on a phone](screenshots/phone-custom-orders.png)

## Order statuses

Each order shows one seller-facing status. Each status says what happens next,
and internal steps fold into it. The seller agreed this list on 2026-12-03,
keeping the names the **Order statuses** frame proposed and giving the print
file its own status, Preparing print.

| Status | Group | Leaves when |
|---|---|---|
| Needs a clearer photo | Needs you | The buyer sends a new photo in Etsy Messages (the extension captures it, and the photo check runs again), or the seller chooses Generate anyway |
| Generating | Waiting | The design agent saves its versions |
| Pick a proof | Needs you | The seller sends the proof on Etsy |
| Proof sent | Waiting | The buyer's reply is classified, or the print-anyway time passes (48 hours by default): the proof counts as approved and the app drafts a printing notice |
| Review revision | Needs you | The seller sends the revision |
| Buyer asked a question | Needs you | The seller answers on Etsy |
| Extra revision requested | Needs you | The seller presses Make it anyway (after replying with the price and the buyer paying), or the buyer approves or asks a question instead. Only a change request past the free revisions and the free extra one comes here (design.md, *Revision limits*) |
| Preparing print | Waiting | The print file is ready and the Printify order is on hold. A print file that fails its checks goes to Blocked |
| Approve in Printify | Needs you | The seller approves the on-hold order in Printify |
| In production | Waiting | Printify reports a shipment |
| Shipped | Done | Etsy reports it delivered, or 60 days pass after the last shipment with no delivery report; either way it closes |
| Blocked | Needs you | T3 Code starts, or credits or auth come back (retried on the next hourly sync); the seller's Retry now; for a print file, a supplied or agent-made file that passes, or Print anyway |
| Cancelled | Done | Stays |

The order page's stepper groups these into five stages: **Photo, Proof, Buyer
approval, Printing, Shipped** (`STAGE_OF` in `_order.ts`). Needs a clearer
photo and Blocked mark their stage as a warning.

## The order page

![Order page, Pick a proof](screenshots/order-pick-a-proof.png)

One layout serves every status. On desktop:

- **Head:** ← Custom orders, the receipt number, the status, then listing ·
  variant, and **Open in**. Under it the buyer and ship dates, then the stepper.
- **Left column:** the current design beside its mockup on the shirt colour
  the buyer ordered, the version strip, then the buyer's photo and answers. It
  scrolls on its own when it is taller than the window.
- **Right column:** the Next card on top, then the timeline.

The page fills the window, so the timeline scrolls inside its column and never
pushes the Next card off screen.

### Next card

The one thing to do now. Its main button acts directly; the other buttons open
a tool.

| Status | Main button does | Other buttons |
|---|---|---|
| Pick a proof | **Send proof for approval**: opens the order on Etsy in Chrome (the Etsy API gives no conversation link); from its conversation the extension attaches both images and fills the message | Refine design, Adjust mockup |
| Proof sent | **Send a reminder now** (same hand-off). The body gives the reminder time (the stated reply time, 24 hours by default) and the print-anyway time (48 hours) | — |
| Review revision | **Send the revision for approval** (same hand-off) | Edit again, Adjust mockup |
| Needs a clearer photo | **Ask for a new photo** (same hand-off, no images) | Generate anyway |
| Extra revision requested | **Reply with price** (same hand-off): fills a message saying another revision is $5.50 ("a small fee" when the price is cleared), and that the seller will send a custom order on Etsy to pay for it. The body lists the steps: create a custom order in the conversation (Etsy prices it in the shop's currency, about NOK 55, with free shipping), wait until the buyer has paid, then press Make it anyway | **Make it anyway**: runs the edit on the change notes kept for the request, as an automatic revision does |
| Approve in Printify | **Approve in Printify**: opens the on-hold order in Printify | — |
| Generating | **Generating…**, disabled | — |
| Preparing print | **Preparing print…**, disabled. The title reads "Approved: making the print file" | — |
| Shipped | **Track on UPS** | — |
| Blocked | **Retry now** | On a print file that failed: Supply a print file, Fix with an agent, Print anyway |

After the main button is pressed, a line under it says what happened. For
example: "Opened the conversation in Chrome. The extension has filled it in;
press Send on Etsy and the status moves on." The status changes only when the
extension sees the message sent, or Printify reports the approval. The app
never sends on Etsy by itself.

### Design and versions

![Order page, Review revision](screenshots/order-review-revision.png)

- **Edit** pills sit in the upper-left corner of the design and of the mockup.
  They open the Design editor and the Mockup dialogs. They are hidden once the
  buyer has approved.
- Under the mockup, "listing's mockup" changes to "adjusted for this order"
  after a change in the Mockup dialog.
- The **version strip** lists every version: candidates before the first
  proof, then revisions. While the status is Pick a proof or Review revision,
  clicking a version makes it current, and the proof uses it. In other
  statuses the strip is read-only.
- **Checks.** Passed checks are never shown. A version that failed a check
  after the agent's retries carries a warning icon in the strip, and the
  warning text shows under the design when that version is current.
- **No design yet.** Needs a clearer photo shows the buyer's photo with the
  problem area outlined and **Generate anyway**. Blocked shows the photo and
  says nothing was generated.

### Timeline

The timeline holds Etsy messages and the app's own steps in time order. It
opens scrolled to the newest entry. When older entries are hidden above, a
"Scroll up for older" pill sits at the top. **All / Messages / App** filter
it, and **Etsy** opens the conversation.

| Entry | Shows |
|---|---|
| Buyer message | The text. Pre-order messages carry **Before the order**. Under it: the classification chip, "→" and what it did, and **Not right?** |
| Seller message | The text, with the design and mockup thumbnails when it carried a proof. |
| Order placed | Variant, photo count and the name answer. |
| App step | A one-line title and detail, for example "Photo checked and cropped to the dog". |
| Design agent run | "Design agent run · 2 versions · 1 regenerated for stray text", the models, generations and cost, thumbnails, and **Open agent session**, which opens the T3 thread it ran in. A seller session the agent opened in the order's thread gets one entry when it closes, with its versions and total cost. |
| Warning | A failed step, for example "Photo check failed: too dark". |

Classifications are **Changes requested**, **Approval**, **Question** and
**Note, no reply needed**. **Not right?** opens a menu with the other three.
Choosing one shows "Re-run as …: the order updates when you confirm" in place
of the action. The prototype does not draw the confirm step.

### Design editor

![Design editor](screenshots/order-design-editor.png)

A dialog that covers most of the screen and tells the design agent what to do.

- **Context:** the buyer photo (with **Re-crop**), the style reference
  ("set on the listing" opens the Customisation tab) and what the buyer said
  after ordering, plus the name answer.
- **Job:** **Edit** the current version, or **Generate new**.
- **Notes for the agent:** for an edit, what should change. The buyer's
  change request is filled in when there is one. There is no prompt field;
  the style lives on the listing and the rules in the design skill.
- **Models · from the listing:** the agent may use only these.
- **Budget for this run:** up to N generations, with the most it can cost.
  Failed checks are regenerated within it.
- **Run design agent** starts a headless run. While it runs, the editor shows
  "Design agent working" and the current step. When it finishes, the new
  version is current and the run appears in the timeline.
- **Open agent session** links to the order's T3 thread once it has one (its
  first agent job starts it). Ask the agent there for anything the editor
  doesn't cover; versions it saves appear in the strip like any other. It
  starts nothing itself.
- The footer line counts revisions: "Free until the first proof is sent", then
  "Sending the result uses N of 2 free revisions".
- **Versions** on the right show the current design, its mockup and the strip.

The editor is locked, with the reason shown, after approval and while Blocked.

### Mockup

![Mockup dialog](screenshots/order-mockup.png)

The same picker as the listing's proof mockup (see
[Proof mockup](#proof-mockup)), in order mode:

- Colour chips show only the colour the buyer ordered. Templates without a
  photo in that colour are dimmed, and their note says which colours they have.
- The listing's default template carries **Listing default**. Changing the
  template or position marks it **This order**, and **Reset to listing**
  appears.
- **Adjust position** turns on the drag, resize and tilt handles, within the
  template's limits, as on the Listing Images tab.

Changes apply to this order only. The picker keeps the seller's own choice
while a change saves, and a nudge made during a save is sent after it. Another
open page of the same order follows the change without a timeline entry.

### Blocked

![Order page, Blocked](screenshots/order-blocked.png)

When T3 Code isn't running, the design agent can't start: `t3` fails within a
second. The order goes to Blocked:

- the timeline shows "Design agent couldn't start: T3 Code isn't running";
- the Next card reads **Start T3 Code** and explains that the app retries at
  the next hourly sync;
- **Retry now** tries at once.

The Design editor and Mockup are locked until it runs.

A design run that asked a question in the order's T3 thread and got no answer for 4
hours is stopped. The order goes to Blocked with **Retry now**, and the
timeline says "Stopped: the design agent's question went unanswered for 4
hours". There is no Stop button.

**The print file.** When the approved design's print file fails its checks,
the Next card reads **The print file needs fixing** with the checks it failed,
and offers:

- **Supply a print file**: pick a PNG; the app runs the same checks at once,
  and the Printify order follows when they pass;
- **Fix with an agent**: sends a job into the order's T3 thread that only
  makes a print file from the approved design (for example, removing
  semi-transparency); its file is checked the same way;
- **Print anyway**: a confirm that lists the failed checks, then the file goes
  to Printify as it is. The timeline records the override.

The design the buyer approved never changes.

## Listings page

![Listings page](screenshots/listings.png)

The existing Listings page gets four small changes:

- A **Kind** filter beside Status: All kinds, Stock, Custom designs. On the
  phone both are in **Find listings**, the sheet with the search.
- A **Custom** tag after a custom listing's name.
- On custom listing rows, an orders link: "4 orders · 2 need you". It opens
  Custom orders. On the phone it is a line of its own under the row.
- On the deploy page, a custom listing whose draft was deleted on Etsy says
  "This listing was deleted on Etsy" and offers **Create it again** (the next
  deploy makes a new draft) and **Unlink** (the listing stays here, undeployed,
  with its Etsy ids cleared). Nothing happens until the seller picks one.
- A custom listing on a garment profile that isn't a T-shirt has a
  deploy-blocking issue: "Custom designs work on T-shirts only for now"
  (issue #303).
- **+ New listing** opens the editor on a new listing; its design switch makes
  it a custom listing. There is no menu (seller, 2026-12-03).

## Design switch

![Design switch](screenshots/custom-design-switch/after-custom-sample-preview.png)

Every listing's design section starts with a two-way switch, **One design
file** / **Designed per order**, whichever New listing button opened it. It is
the only way to make a custom listing. The switch has no
heading: both options already say "design". Variation V1 of the
[custom design toggle](../../../src/ui/design/scenes/custom-design-toggle/_brief.md)
mockups.

- **Designed per order** saves `kind: custom`, adding a `custom:` block with
  the default proofs the first time. A summary card takes the design picker's
  place: the style reference, the buyer question and sample counts, and **Set
  up in Customisation** (**Edit in Customisation** once a style or question is
  set), which opens the Customisation tab. That tab shows only while the
  listing designs per order.
- **One design file** on a listing with a style, questions or samples asks
  first, in a dialog. `kind: stock` is saved and the `custom:` block and the
  `samples/` folder stay, unused, with no issue raised, so switching back
  brings them back. With nothing set up it switches without asking.
- Once the listing has deployed as its kind (`kind_locked` on the listing),
  the other option is disabled and the hint says why, instead of the deploy
  refusing the switch.
- **Variants**: the stage mocks the newest preferred sample proof up on the garment
  profile's preview template in the colour picked on the left. Until the
  Customisation tab has made one, it shows the shirt with a dashed outline
  where each order's design prints. There is no sample picker under the stage
  (seller, 2026-12-03).
- **Listing Images** print a sample's proof on each mockup, chosen per image
  (seller, 2026-12-03), so different images can show different pets:
  - a new mockup prints the newest of the samples' preferred proofs (the first
    on a tie);
  - a picker under each gallery tile, and beside the preview of the selected
    one, changes the sample it prints. Its options are each sample's preferred
    proof ("Frenchie · Nano Banana 2.1"); no other proof can be printed
    (seller, 2026-12-18);
  - the choice is saved with the gallery entry in `listing.yaml`, and the
    previews, the plan and the deploy's gallery images all print it at the
    mockup's own position;
  - a mockup with no sample, or one whose sample or proof has gone, or whose
    proof isn't its sample's preferred one, blocks the deploy on the Listing
    Images tab ("Choose a sample for flat-lay-01 · black", "Sample s2 was
    removed: …"), and its picker says so in red. With
    no proofs yet the issue says to add a sample on the Customisation tab and
    generate it;
  - **Remove** on a sample that gallery images print asks first, naming them;
  - the listing's own photos print nothing and need no sample;
  - switching to One design file keeps the choices unused, with the rest of
    the custom setup; that listing's mockups print its design file again.

## Customisation tab

![Customisation tab](screenshots/customisation-tab.png)

A custom listing gets a **Customisation** tab after Listing Details. It is one
page in two sections, with a samples panel that stays in view on the right.

### Inputs: what every order starts from

**Buyer questions.** The Etsy personalization questions, in order:

- Each row shows its type, the question text, required or optional, any limit,
  and the variable it fills, for example `{subject}` or `{name}`. The bin
  deletes it.
- **Add question**, or clicking a row, opens an inline editor. It asks for:
  - the type: Photo upload, Text or Choice;
  - the question;
  - required or optional;
  - max characters (Text) or the options (Choice);
  - which variable it fills.
- The footer shows "2 of 5 · Etsy allows one photo upload". Photo upload is
  disabled once the listing has one.

**Style.**

- **Style reference:** the image, its file name, "No lettering in the image.
  Describe lettering in the brief.", **Replace** and **Remove**. With no
  reference, a drop zone asks for one.
- **Style brief:** a short description of how the style looks, using
  `{subject}` and `{name}`. Rules every design needs (key-colour background,
  keeping markings, print area, text checks) live in the design skill, not
  here.

### Outputs: what every order gets

**Proofs per order.** One row per proof:

- each row has a model, why you would pick it, its cost, and a bin;
- **Add proof** sits underneath, with "2 proofs to pick from · about $0.08 per
  order";
- the last proof cannot be deleted, and four is the most.

The same model can appear twice.

#### Proof mockup

The template and position every order's proof starts from. The row is a
summary like the rows above it: the template printing the first sample's first
proof (the first sample that has one), or the style reference until a sample
has a proof, in the colour samples are shown in. Beside it are the template's
name, "Shown on Pug's proof, in the colour each buyer ordered · default
position" (or "the style reference", "position adjusted") and **Change
mockup…**. With no proof mockup yet it says so and offers **Choose a mockup…**;
with neither a sample proof nor a style reference it asks for one first.

**Change mockup…** opens `MockupPicker` in a wide dialog over the page, the
same dialog the order page's Mockup tool uses, previewing the same design as
the row. Clicking a template picks it (the dialog shows no **Use as proof
mockup**), and **Adjust position** moves it. Only **Use this mockup** saves;
**Cancel**, the close button, Escape or the backdrop leave the proof mockup as
it was. In the picker:

- **Template list:** the app's label search, "N of M templates" and the
  template list. A template's colour chips preview it in that colour. A colour
  with no photo is struck through, and its note says that orders in that
  colour fall back to the next template that has one.
- **Choosing:** the picked template carries **Proof default**.
- **Preview:** the preview with **Adjust position** and **Reset to template**.

### Samples

Samples are pretend orders for checking the setup before deploying.

- **Generate** (beside the Samples heading) runs the design agent over every
  sample with the current proofs per order. While it runs, the heading shows
  "N × M proofs".
- **Agent session** opens the listing's samples thread, which every Generate
  is sent into. It shows once the first Generate has started that thread.
- A new proof replaces the sample's proof from the same model under the same
  name, so mockups that print it follow it. The replaced proof is kept out of
  sight in the sample's history.
- **max $** caps the run's spend, retries for failed checks included.
- Each proof of a sample with more than one has **Prefer** under it; the
  preferred one shows a filled star and **Preferred** (seller, 2026-12-18).
  Until the seller prefers one, the sample's first proof is preferred. Only the
  preferred proof is printed on the listing's mockups and offered in the image
  editor; preferring another moves the gallery images that print the sample
  to it. The proofs in the panel and its lightbox still show every proof on
  the proof mockup, so the seller can compare them.
- The selected sample shows its **inputs first**: each question's answer, with
  **Edit inputs** and **Remove**. Then its proofs, two side by side, each a
  design beside its mockup on Ivory. A proof that failed a check shows its
  warning.
- Clicking a design or a mockup opens the app's `Lightbox`. The arrows walk
  through every sample's proofs, design then mockup ("Frenchie, no name · GPT
  Image 2 · mockup on Ivory", 4 / 12).
- The **strip** at the bottom selects a sample. A sample not yet generated
  shows its photo greyed with **Not run**, and one with a failed check shows a
  warning mark. The last tile is **Add sample**.

![Sample lightbox](screenshots/sample-lightbox.png)

**Add sample** and **Edit inputs** replace the panel with a form built from
the current question list:

- each question becomes a field: an upload zone for a photo question, a text
  box for text, a dropdown for a choice;
- adding a question adds a field;
- **Save sample** stays disabled until every required question is answered
  ("Answer the required question first");
- a saved sample shows Not run until the next Generate.

![Add sample](screenshots/customisation-add-sample.png)

## Buyer messages tab

A custom listing gets a **Buyer messages** tab after Customisation ("Messages"
on a phone). The left column lists the seven messages in the order a buyer
meets them, numbered, each with when it is drafted and where its text comes
from: *Shop default*, *This listing*, or the title of another common-copy file.
A default file whose text differs from the packaged one shows *Edited*.

The right column shows the chosen message:

- **Preview** fills the text from the listing's samples as orders, one sample
  at a time, with each filled value marked; a line left out because the sample
  has no value for it is counted under the bubble. A listing with no samples
  previews with each placeholder's name and says so. A placeholder the listing
  doesn't have shows the refusal instead.
- **Text from** is the common-copy picker the Description tab uses: *Written
  for this listing* (starting from the current text), then the buyer message
  files whose targets name this message's kind, searchable, each with how many
  custom listings use it. **New common-copy
  file from this text** makes `buyer_messages/<kind>-<n>.md` and points the
  message at it.
- **Edit** puts placeholder chips above the text, in two groups: the order's
  and this listing's questions (labelled by the question); a chip inserts at
  the caret. A shop default is read-only, with no chips: a note says advanced
  users edit its file in the workspace, with **Edit for this listing only**.
  Editing another file other listings use warns how many, with the same **Edit
  for this listing only**. A file saves when the text loses focus; a file
  changed on disk since it was read says nothing was overwritten and reloads.
  Text written for the listing saves with the listing. **Use the shop default**
  drops the listing's own text.

On a phone the tab shows the list first; a message opens its detail, with **All
messages** to go back.

## Etsy extension

![Proof ready](screenshots/extension-proof-ready.png)

Studio assist lives in Etsy's reply box: a status chip in the box's toolbar row, after
Etsy's image, discount and saved-replies icons, and a tray just above the box. The seller
picked this layout ("Tray", direction B on the marver board `chrome-extension`) on
2026-12-03, because the earlier panel under Etsy's order card sat at the bottom of a long
sidebar. Where Etsy's reply box isn't one the extension knows, the same chip and tray float
as a panel at the top of the page. The extension's own design is in [design.md](design.md)
and [extension-updates.md](extension-updates.md); this section covers what the seller clicks.

- **Chip.** The order's status in words ("Pick a proof", "Review revision", "Extra revision
  requested"), coloured by its Custom orders group, or "Not connected" / "Updating". It
  opens and hides the tray; the tray opens on its own when there is something to insert or
  a reply to read.
- **Proof ready.** The tray shows the Next card's title, the two attachments (design and
  mockup), the message it fills, **Insert proof** and **Change in app**. Capture thread and
  Open order in app are icons in the tray's head.
- **Proof inserted.** The images are attached and the message is in Etsy's reply box. The
  tray is one line, "Added to your reply… Edit freely, then press Send", with **Undo**.
  Nothing is sent until the seller presses Etsy's Send.
- **Sent.** When the next capture finds the message, one line says it was sent and logged
  in the app, with the Next card's title.
- **Reply captured.** For Marco's reply: the quoted reply, how the app read it ("Changes
  requested"), what the app did, **Open order in app**, and "Read it wrong? Change it on the
  order page".
- **Extra revision.** The price message, **Insert price reply**, and the three steps: send
  the price reply, make a custom order for it in the conversation, then press Make it
  anyway in the app once it's paid.
- **Not connected / updating.** One line each, with **Try again** when the app can't be
  reached.
- **Popup** (toolbar icon). *Waiting on you* first: the orders in the Needs you group, each
  opening the order on Etsy (`GET /api/extension/needs-you`). Then the app connection, the
  hourly check's last run, **Check now** and **Open app**, and the App URL with **Test
  connection**, folded unless the app can't be reached.

![Proof inserted](screenshots/extension-proof-inserted.png)
![Reply captured](screenshots/extension-reply-captured.png)
![Extra revision](screenshots/extension-extra-revision.png)
![Popup](screenshots/extension-popup.png)

## Phone

![Order on a phone](screenshots/phone-order.png)

**Upright**, the order page is one column:

- the head, a compact progress line ("Step 2 of 5 · Proof") and a **Timeline**
  button with the entry count;
- the Next card, with its main button full width;
- the design and mockup with Edit pills, and the version strip;
- the buyer.

**Timeline** slides the timeline in from the right over the page, opened at the
newest; the backdrop, Escape, the close button or a swipe to the right puts it
away. A regular order's page on a phone does the same.

The Design editor and Mockup open as full-screen sheets with **Done**.

**Sending on a phone.** Proofs, reminders and photo requests go through the
Chrome extension, so the main button reads **Send from your computer**. A line
explains that the Etsy extension sends it from Chrome on the computer.
Approve in Printify, Track, Retry now and Make it anyway work as on desktop.

**Customisation upright** follows the desktop order: Inputs, Outputs, then
Samples. Proof mockup is the same summary, and **Change mockup…** opens the
picker in a full-screen sheet instead of the dialog. Each sample's proofs stack one per row, and Add sample
is a full-screen sheet.

![Customisation on a phone](screenshots/phone-customisation.png)
![Samples on a phone](screenshots/phone-customisation-samples.png)
![Add sample on a phone](screenshots/phone-customisation-add-sample.png)
![Design editor on a phone](screenshots/phone-order-design-editor.png)

**On its side**, the app uses its landscape phone layout: the side rail, and
page actions beside the title. The order page is two columns, as on desktop.
The Customisation tab puts the setup on the left and the Samples panel on the
right.

![Order on a phone on its side](screenshots/phone-landscape-order.png)
![Customisation on a phone on its side](screenshots/phone-landscape-customisation.png)

## Prototype-only behaviour

None of this is product behaviour:

- The dashed **Prototype · show** strip on the order page switches between
  eight fixture orders, one per status.
- A Custom orders row remembers the clicked receipt in `localStorage` so the
  order screen opens it. The app uses the route instead.
- **Run design agent**, **Generate** and **Retry now** are timers that reuse
  fixture images. The agent session links, Re-crop, Sync orders and Printify go
  nowhere.
- Uploads in the sample form "upload" a fixed fixture photo.
- The mockup in the lightbox is a generated SVG of the fixture shirt photo.
  The app shows the rendered mockup.
- The phone landscape frame forces the app's landscape phone stylesheet,
  because a canvas frame has no touch pointer.

## Open questions

- **Shop settings:** processing time and the provider order left the listing for
  Admin → Settings → Custom designs, which has two tabs. **Orders**: reply within,
  print anyway after, free revisions, extra revision price (empty says "a small
  fee") and the processing time, read-only, beside "How an order goes", a
  timeline and revision cards that follow the fields as they are typed.
  **Design agent**: the T3 project (the workspace root, Ready or Needs setup with
  what is missing, and **Set up**, which also adds the T3 Code project when there is
  none); the image providers, Kittl first and Kie when Kittl is out of credits by
  default (2026-12-03), with Kittl's and Kie's balances as the last design run saw
  them and *Keep N a day for using Kittl yourself* when Kittl comes first: 10 by
  default, 0 turns it off. While Kittl's monthly credits left per day until they
  renew are fewer than that, design runs try Kie first (design.md, *Generation
  providers*). Then each run's limits: runs at once, time limit, images and spend.
  The tab shows a red icon when design runs can't start, amber when Kittl is under
  the reserve. Print files use fixed defaults, and buyer messages are set on each
  custom listing.
- **Phone Next card copy:** on a phone the body still describes the Etsy
  hand-off. Phone copy should say the send happens on the computer.
- **Phone Etsy link:** on a phone the timeline's Etsy link should open the
  Etsy app or website, not the extension.
