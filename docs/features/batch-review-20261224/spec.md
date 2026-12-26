# Reviewing a batch

Status: design agreed 2026-12-24 after 15 rounds with reviewers and the seller's first look. The
seller has confirmed the flag without a reason. [To confirm with the seller](#to-confirm-with-the-seller)
lists what still needs a yes.

This spec owns what the feature does. The [interactions document](interactions.md) owns how each
control behaves and which mockup code to copy, the [technical design](technical-design.md) owns how
it is built, and the [plan](plan.md) owns the delivery order. How the design was reached is in the
[report](report.md).

## Why

A finished batch is up to 25 drafts, and the seller checks every one before it goes to Etsy. Today
the batch page is a table of names. Checking a listing means opening its editor, visiting two or
three tabs, pressing *Mark reviewed* and going back, 25 times.

What the seller looks at, in this order:

1. the images
2. the title
3. the description lead

They also want to know that the garment profile, pricing plan and description template are the
right ones. They can look at the tags, and usually don't.

The review shows one listing at a time with all of that on one screen, and one button that approves
it and brings up the next.

## What the seller gets

| # | Change | Laptop | Phone |
|---|---|---|---|
| 1 | A review that goes from listing to listing, with every image, the title and the lead on one screen | yes | yes, read top to bottom |
| 2 | One button that approves and moves on | yes, also Enter | yes, once every image has been on screen |
| 3 | A flag on an image that is wrong, which holds that listing back | yes, also F | yes |
| 4 | Title, lead and tags changed in place | yes | yes |
| 5 | One line that says whether garment, description and price are the batch's, and a question when one isn't | yes | yes |
| 6 | A last screen with what is left to fix and one button that takes the rest to Etsy | yes | yes |
| 7 | *Review* on the batch page | yes | yes |

## Words

| Word | Means |
|---|---|
| Approve | The seller's judgement that a listing is good to go. Before this feature the app called it *Reviewed*; the stored value is the same |
| Flag | A mark on one image that says something is wrong with it. It has no reason |
| Setup | A listing's garment profile, description template and pricing, compared with the batch's |
| Shared image | An image or video that came with the listing template and is the same on every listing, such as a size guide |
| Set aside | Flagged, or can't go to Etsy yet for a reason the review can't mend. The review passes over these until the last screen |
| Waiting | Not approved and not set aside. A listing that only lacks its title or lead, or whose title is too long, is waiting too |
| Skipped | Passed over with *Skip for now*, for this visit |

## Opening and leaving

- **Review 7 listings** on the batch page opens the first listing that is waiting, with or without a
  title. When none is waiting it opens the last screen. The number is how many aren't approved. With none
  left it reads **Review**.
- The review fills the window. The app's sidebar and tab bar aren't there.
- The arrow at the top left goes back to the batch page. The review can be left and opened again at
  any time: approvals, flags and answers are kept, on every device.
- Each listing in the review has its own address, so a reload stays on it. Back leaves the review
  instead of walking through the listings already seen.

Which listings are in it: every listing the batch made that can be reviewed today. A listing that is
still being drafted, was never created or has been deleted isn't. The last screen says *2 still being
drafted* while there are any, and they join at the end when they're ready.

## One listing

### Images

- The first image is large, at the left. Every other image is on a wall at the right: photos and
  video first, then one image per colour with the colour's name.
- The colours are small, under half as wide as a photo. A colour is the first image on another shirt,
  so the only thing left to see is whether the print stands out.
- Everything shows without scrolling in the window sizes in the interactions document. Images
  keep the same place and size from one listing to the next, so the seller learns where to look.
- Pressing an image shows it large at the left. ← and → go through all of them.
- *Larger* opens the image as big as the window allows. *Zoom all prints* brings every print close
  at once.
- Shared images aren't on the wall. Each is a small named link that opens it large. They have no
  *Flag* and no *Edit*, because they are the same on every listing.

### Title and lead

They are under the first image, as wide as it is. A press puts the cursor in the text. Enter saves,
Esc puts back what was there. The title counts its characters against Etsy's 140 while it is being
edited.

Text the AI proposes for a listing isn't shown in the review. It stays in the editor's AI Mode.

### Setup

One line names the garment, the description and the price, with a tick on each that is the batch's.
"The batch's" means what the listing template said when the batch was made. The price shows the
plan's name and its lowest and highest price.

Pointing at a part shows what it is, so the seller knows that it is the right one:

| Part | Shows |
|---|---|
| Garment | the profile's file, the garment, who prints it, the print area, its sizes, how many colours the listing sells |
| Description | the text's file, its summary, its first three lines |
| Price | the plan's file, the price of each size, the colours with prices of their own |

It says too whether the batch has the same and, when it doesn't, what the batch has. Pressing a part opens
the listing's editor where that part is chosen, and *Back to review* leads back. The app has no editor for
the files themselves. On a phone a press on the setup shows all three in one sheet.

A part that isn't the batch's is amber, and the review asks about it before the listing can be
approved. See [Setup questions](#setup-questions).

### Tags

*13 tags* opens the list, where a tag can be taken out or added. Etsy's limits hold: 13 tags of 20
characters each.

### Everything else

*Full editor* opens the listing in today's editor, whose way back returns to the review.

## The main button

There is one button, always in the same place. Its words say what it does, and Enter presses it.

| The listing | Button | Beside it |
|---|---|---|
| is approved | **Next** | *Approved*, Undo |
| has a setup question open | the question and its answers, in the button's place | |
| is flagged | **Next** | *Held back until it's fixed* |
| has no title, no lead, or a title over 140 characters | **Write a title first**, **Write the lead first** or **Shorten the title first**. It puts the cursor there | *Skip for now* |
| can't go to Etsy for another reason | **Next** | *Can't go to Etsy yet*, and where the problem is |
| has an image that didn't load | **Next** | *An image didn't load*. The image offers Retry |
| has none of these | **Approve and next** | |

The first row that applies wins. *Next* goes to the next waiting listing that isn't skipped, going round
to ones passed over earlier. When there is no other, *Next* reads **Finish**, *Approve and next* reads
**Approve and finish**, and both open the last screen.

- *Skip for now* goes on like *Next*, and the review doesn't come back to that listing by itself on this
  visit. Writing the words it lacked ends that. Going to the listing by hand shows it as it is, and
  opening the review from the batch page asks about it again.
- After approving, *After Rain approved, Undo* stands beside the button for eight seconds. Undo takes
  the approval back and returns to that listing.
- A second press right after the first does nothing, so nobody approves a listing they haven't seen.
- The button waits until the listing's images have loaded.

Approving doesn't send anything to Etsy.

## Flags

- *Flag* marks the image on screen. Pressing it again takes the mark off. No reason is asked for
  or kept.
- A listing can have several flagged images.
- Flagging takes an approval away. Approving a listing takes its flags off, here and from *Approve*
  in the editor. So does deploying it, which marks it approved today.
- When a flagged image changes, whoever changed it and wherever, the flag has done its job. The
  image reads *Image changed*, and the listing waits for Approve again.
- A flag goes when its image leaves the gallery. It stays through a new order of images and a renamed
  listing.
- The batch page shows **Flagged** on a listing that has a flag.

## Setup questions

| Part | Differs when | The question offers |
|---|---|---|
| Garment | the listing uses another garment profile | *Keep*, and *Full editor* |
| Description | it uses another description template, or text of its own | *Use* the batch's, *Keep* |
| Price | its pricing plan, own prices or prices per colour aren't the batch's | *Use* the batch's, *Keep* |

- One question at a time, garment first, then description, then price.
- Garment has no *Use*: colours, mockups and prices all depend on it, so changing it is the editor's
  work. While the garment differs, price has no *Use* either.
- *Use* writes the batch's values into the listing. Undo puts the listing's own back.
- *Keep* is remembered, and the setup line says so: *Launch sale kept, $19.99 to $25.99*. *Choose
  again*, beside what the part is, asks again. The question also comes back when that part of the listing changes later.
- An approved listing isn't asked.

## What can't go to Etsy yet

The review shows a listing's blocking problems, the ones that stop a deploy today. A missing title or
lead is written on the spot. Anything else is fixed in the full editor. Warnings that don't stop a
deploy aren't shown.

A listing with such a problem can't be approved in the review until the problem is gone. One that only
lacks its words is reviewed in its turn, since they are written while its images are looked at. One with
any other problem is set aside.
*Approve* in the editor and on the batch page still works as before.

## The last screen

It comes after the last waiting listing and has an address of its own. The heading says where the
batch stands: *9 approved, 1 listing flagged*, or *All 10 approved*.

Each listing that isn't approved has a card:

| The card says | It offers |
|---|---|
| **Flagged**, with the image | *Edit this image*, *Remove flag*. For a video, *Open in full editor* |
| **Image changed**, with the new one | *Approve*, *Edit again* |
| **Flag removed** or **Nothing flagged** | *Approve*. After removing a flag, *Put the flag back* |
| the setup question | its answers. *Approve* waits for them |
| **No title yet**, **No lead yet**, or the blocking problem | *Write it*, or *Open in full editor* |

Every card has *See the listing*. A listing with several flagged images shows each of them on its
card. The approved listings are beside the cards, by first image and name, and pressing one opens it.

### Sending

**Send 9 drafts to Etsy** opens today's deploy page for the approved listings that have something to
send. That page plans, shows what will change, and deploys when the seller says so. The button reads
*Send 9 listings to Etsy* when any of them is already there.

- It works while some listings are held back. It is outlined then, and filled once everything is
  approved. The line beside it says what stays behind and which listings keep a setup of their own.
- Enter never presses it. It says *Enter doesn't send. Click the button when you're ready.*
- With nothing new to send it is disabled and says so.
- While a deploy of this batch runs, or its result hasn't been looked at, that deploy's status stands
  in the button's place, as on the batch page.

## On a phone

The page reads top to bottom: first image, title, lead, setup, then every other image. The button at
the bottom stays under the thumb and first brings up what hasn't been seen:

1. *Read the rest*, when the words don't fit on the first screen
2. *See all images*
3. *5 more images*, for as long as some haven't been on screen
4. *Approve and next*

A listing with one image has only the first and the last step.

An image counts as seen once three quarters of it has been on screen and it has loaded. The words count as
read once their end has been on screen. What was seen stays seen while the review is open, unless it
changes. An approved listing doesn't ask for this again.

Pressing an image opens it across the screen, and a swipe brings the next. Edit, Flag and Zoom are
under it. The count at the top opens the whole batch.

The review is laid out for an upright phone. Held sideways, it keeps that layout.

## When something goes wrong

- **A press the server refuses** goes back to how it was, with the message beside the button. Going on
  to the next listing doesn't wait for the answer. If an approval fails after the seller has moved on,
  the message names the listing and offers to go back. Until the server has answered every press, the
  browser asks before the page is closed or reloaded. An iPhone doesn't ask, so a press is sent even
  when the page goes right after it.
- **Words that can't be saved** stay in the field with the reason. The review doesn't leave the
  listing until they are saved or put back.
- **No connection.** What is on screen stays. Approve and Flag fail with a message and can be pressed
  again.
- **A listing that was deleted or renamed meanwhile.** Deleted, it leaves the review and the next one
  opens. Renamed, nothing changes, because the review follows the batch's row.
- **A second device.** Approvals and flags made on it show here when the window comes back into view.
- **A batch that doesn't exist** says so and offers the Batches page, as the batch page does.

## Speed

Where a row gives a time after a press, it is from the press to the painted result, as a median of
ten runs on the test workspace, at 1440 x 900. *Slow link* adds 200 ms of latency at 5 Mbit/s. R1 and
R3 are what the order page reaches today for the same kind of press. R2, R4, R5 and R8 are targets
set without a measurement behind them. The PR that owns one measures it first, and the seller decides
if it can't be met.

| Id | What | Must be |
|---|---|---|
| R1 | Next listing by Enter, J or K: its first image, title and lead showing | 50 ms local, 100 ms slow link, once the listing before has been open for 3 seconds |
| R2 | The same, with every image on its wall showing | 150 ms on both, under the same condition |
| R3 | Approve or Flag: the button, the mark and the count changed | 50 ms on both |
| R4 | An image on the wall pressed, showing large | 50 ms local, 100 ms slow link, once the listing has been open for 3 seconds |
| R5 | The server's answer for a batch of 25 listings with 20 images each | 200 ms |
| R6 | Layout shift while going from listing to listing | 0.02 at most, and the main button doesn't move |
| R7 | Longest task while going from listing to listing | 50 ms at most |
| R8 | JavaScript every page loads | at most 3 KB more at the end of the stack |

The slowest run of R1 and R3 may be twice its number. Going to a listing whose neighbour was on screen
asks the server for nothing, which a test counts. Motion is at most 180 ms, moves only position and
opacity, never holds up a press, and is off for people who ask for reduced motion.

## What this changes in earlier documents

- [Batch creation](../batch-creation-20260927/spec.md), *Review workflow*: the batch summary is no
  longer the only place to review a batch, and there is now a review that goes from listing to
  listing. *Only Mark needs review clears it* becomes: Mark needs review and a flag clear it.
  Everything else there stands: opening a listing doesn't approve it, a later edit doesn't take the
  approval away, a deploy approves, and `plan` and `apply` never read it.
- [Batch creation interactions](../batch-creation-20260927/interactions.md), section 7 (*The batch's
  only review surface*) and section 8 (*Back to batch*): the same, and a listing opened from the
  review goes back to the review.
- [Faster orders and a new look](../faster-orders-new-look-20261222/spec.md) left a batch review
  walk-through for later. This is it.
- The words *Mark reviewed*, *Reviewed* and *Deploy reviewed* in the app became *Approve*, *Approved*
  and *Deploy approved* (C7).

## To confirm with the seller

The design made these choices. The seller said yes to C7 on 2026-12-26 and hasn't answered the others,
which are built as they stand here.

| # | Choice | If the answer is no |
|---|---|---|
| C1 | A flagged listing is passed over and fixed at the end, not on the spot. *Edit* on the image is there for fixing it at once | *Flag* would open the editor. PR 4 and PR 8 change |
| C2 | Approved listings can be sent while others are held back | The button waits until nothing is left. PR 8 changes |
| C3 | *Send* opens today's deploy page, where the seller sees the plan and presses Deploy | Deploying from the review itself is a feature of its own |
| C4 | Title, lead and tags change in place, and everything else in the full editor | PR 6 changes |
| C5 | Shared images can only be looked at. The mockup had *Edit in the template*, but a change to a listing template doesn't reach listings that are already made, so the button would promise something that doesn't happen | Changing one shared image on every listing of a batch is a feature of its own |
| C6 | Editing an image of an approved listing leaves it approved, which is today's rule. The mockup took the approval away | PR 7 clears it when the seller comes back from *Edit* |
| C7 | The app says *Approve* and *Approved* everywhere instead of *Mark reviewed* and *Reviewed* | Leave out PR 11 |

## Out of scope

- Editing images in the review. *Edit* opens today's tools.
- Accepting AI proposals, or asking for new ones.
- Deploying from the review, and publishing drafts.
- Changing a shared image, or keeping a different price, for the whole batch at once.
- Reviewing listings from several batches together, or listings that aren't in a batch.
- Reasons, notes or messages on a flag.
- A layout of its own for a phone held sideways, or for a tablet.

## Acceptance criteria

The plan names the criteria each PR meets.

| Id | Criterion |
|---|---|
| A1 | The review of a batch comes from one request, with every reviewable listing's words, images, setup, flags and state, in the batch's order |
| A2 | Drafting, never-created and deleted rows aren't in it, and the number still drafting is |
| A3 | Photos and videos, colours and shared images are told apart as the spec says, for a batch with a variation template and for one without |
| A4 | A flag goes on and off, survives a reorder and a rename, is dropped with its image, and reads *Image changed* once the picture differs |
| A5 | A listing is never approved and flagged at once, whichever of the review, the editor, the batch page or a deploy acted last |
| A6 | Garment, description and price are compared with the batch's frozen template. *Use*, *Keep* and Undo leave exactly the values they name, and a part changed after *Keep* is asked again |
| A7 | At 1280 x 720, 1366 x 768, 1440 x 790, 1440 x 900 and 1920 x 1080 everything for one listing shows without scrolling, for the fullest listing and the longest words |
| A8 | Images keep their place and size, and the main button its box, from the first listing of the batch to the last |
| A9 | Enter approves and goes on. Held down, or pressed twice in 450 ms, it approves one listing |
| A10 | Undo within eight seconds takes the approval back and returns to that listing |
| A11 | The main button shows what the table in *The main button* says for each row, and the first that applies wins |
| A12 | *Next* never opens an approved, set-aside or skipped listing, goes round to ones passed over, and opens the last screen when none is left |
| A13 | A press the server refuses is put back with its message, also after the seller has moved on |
| A14 | Title, lead and tags save in place. Esc puts back what was there, a title over 140 characters isn't saved, and an edited lead leaves the description template alone |
| A15 | Every key in the interactions document's table does what it says, and none works while typing, with a modifier held, or through something that covers the page |
| A16 | *Edit* opens the image that was on screen, and coming back shows the same listing and image with the change |
| A17 | The last screen shows each held-back listing with the action its state needs, and following it to the end leaves nothing held back |
| A18 | *Send* takes exactly the approved listings with something to deploy to today's deploy page, never by Enter, and not within a second of the last approval |
| A19 | On a phone, *Approve and next* doesn't show until every image that isn't shared has been seen, at 360, 390 and 430 px wide |
| A20 | The review works by keyboard alone and with a screen reader: every control has a name, the count and the notes are announced, and focus returns where it was when something closes |
| A21 | R1 to R8 are met |
| A22 | *Send* starts today's plan. Nothing else in the review plans, deploys or writes to Etsy or Printify |
