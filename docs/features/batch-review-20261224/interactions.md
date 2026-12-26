# Reviewing a batch: interactions and mockup reference

Status: agreed 2026-12-24, except the choices the [spec](spec.md#to-confirm-with-the-seller) lists for
the seller to confirm. This document records what a screenshot can't show and says which mockup code
to copy. The spec owns what the feature does; where the two disagree, the spec wins and this
document is corrected.

## The mockup

The mockup is a marver scene that works: every button, key and swipe does what it will do in the app,
on made-up listings. It is in [`src/ui/design/scenes/batch-review/`](../../../src/ui/design/scenes/batch-review/),
on the board *Batch review*. To use it, run `npx marver dev` in `src/ui`, open the address it prints,
and press P on a frame.

| Frame | Shows |
|---|---|
| `listing`, `flagged`, `price-differs` | One listing on a laptop: undecided, with a flagged image, and with another price |
| `finished` | The last screen on a laptop |
| `long-batch`, `long-words` | 25 listings, and the longest title and lead |
| `phone`, `phone-image`, `phone-price`, `phone-finished` | The same on a phone |

Screenshots, from the same scene:

| Screenshot | Shows |
|---|---|
| [laptop-listing](mockups/laptop-listing.webp) | A listing as it opens, 1440 x 900 |
| [laptop-image-clicked](mockups/laptop-image-clicked.webp), [laptop-back-to-first-image](mockups/laptop-back-to-first-image.webp) | An image from the wall at the left, and its name while pointed at |
| [laptop-prints-zoomed](mockups/laptop-prints-zoomed.webp) | *Zoom all prints* |
| [laptop-large-view](mockups/laptop-large-view.webp) | The large view, with a flagged image |
| [laptop-after-approving](mockups/laptop-after-approving.webp) | The next listing, with *After Rain approved, Undo* |
| [laptop-image-flagged](mockups/laptop-image-flagged.webp), [laptop-first-image-flagged](mockups/laptop-first-image-flagged.webp) | A flagged image, and a flagged first image |
| [laptop-price-differs](mockups/laptop-price-differs.webp), [laptop-price-picked](mockups/laptop-price-picked.webp) | The price question, and *Launch sale kept* |
| [laptop-tags](mockups/laptop-tags.webp), [laptop-title-edited](mockups/laptop-title-edited.webp) | The tags, and the title while it is edited |
| [laptop-batch-of-25](mockups/laptop-batch-of-25.webp) | The whole batch and the keys, for 25 listings |
| [laptop-end-one-flagged](mockups/laptop-end-one-flagged.webp), [laptop-end-two-images-flagged](mockups/laptop-end-two-images-flagged.webp) | The last screen with one listing held back |
| [laptop-end-image-changed](mockups/laptop-end-image-changed.webp) | A card with *Image changed* and the price still open |
| [laptop-end-all-approved](mockups/laptop-end-all-approved.webp), [laptop-end-enter](mockups/laptop-end-enter.webp) | Everything approved, and what Enter says there |
| [laptop-1280x720](mockups/laptop-1280x720.webp), [with a price question](mockups/laptop-1280x720-price.webp), [with the longest words](mockups/laptop-1280x720-longest-words.webp) | The smallest laptop window |
| [laptop-1440x790](mockups/laptop-1440x790.webp), [laptop-1920x1080](mockups/laptop-1920x1080.webp) | A browser's window on a laptop, and a big monitor |
| [phone-listing](mockups/phone-listing.webp), [phone-all-images](mockups/phone-all-images.webp) | A listing as it opens, and after one press on the button |
| [phone-after-approving](mockups/phone-after-approving.webp), [phone-flagged](mockups/phone-flagged.webp) | Undo beside the button, and a flagged listing at its images |
| [phone-image](mockups/phone-image.webp) | One image across the screen |
| [phone-price](mockups/phone-price.webp), [phone-tags](mockups/phone-tags.webp), [phone-batch](mockups/phone-batch.webp) | The price question, the tags, the whole batch |
| [phone-end-one-flagged](mockups/phone-end-one-flagged.webp), [phone-end-all-approved](mockups/phone-end-all-approved.webp) | The last screen |

The repository is public. The artwork in the mockup was drawn for it, and screenshots in pull requests
use the seeded test workspace.

## What to copy and what not to

| Part | Copy from the mockup | Don't copy |
|---|---|---|
| Layout of a listing | `useWall` in `_parts.tsx` with its constants and its scoring; `groups` | Text widths from tables of average letters (`type`, `lines`), if measuring the real text is as steady |
| Header | `Queue`, `Overview`, `Standing` in `_pieces.tsx`; `SetupLine` in `_Sheet.tsx` | |
| First image and wall | `Big`, `Fix`, `Cards` in `_pieces.tsx`; `Tile`, `Picture`, `onThePrint` in `_parts.tsx` | `Playing`, which is a still that drifts: use `MutedClip` |
| Large view | `Large`, `Rail`, `Named` in `_pieces.tsx` | `InTemplate` (*Edit in the template*), see C5 in the spec |
| Words and tags | `Words`, `TagList` in `_parts.tsx`: the look, Enter and Esc, the count | Their state. Words are saved as the technical design says |
| Main button | `MainButton`, `Choose`, `Note` in `_pieces.tsx` | |
| Rules | The order of cases in `useReview` (`waiting`, `onward`, `settled`) | `useReview` itself: it keeps everything in the page, and the app's state is the server's |
| Last screen | `Finished`, `ToFix`, `Send` in `_pieces.tsx` | |
| Phone | `PhoneReview`, `Viewer`, `useSeen` in `_Phone.tsx` | `Under`: use `PhoneSheet` |
| Keys | `useKeys`, `keepEnterFree` in `_parts.tsx`; `KEYS` in `_Sheet.tsx` | |
| Look | `_review.css`, for sizes, colours and spacing | The stylesheet as a whole, the class names, and `_fixtures.ts` |

Move the look into Tailwind utilities and the shared parts in `components/ui/`, as
[`src/ui/AGENTS.md`](../../../src/ui/AGENTS.md) asks. Nothing in `src/` imports from `design/`.

Three things in the mockup are wrong on purpose or out of date, and the documents win:

- *Edit* in the mockup changes the picture on the spot. In the app it opens the editor.
- In the mockup editing an image takes the listing's approval away. In the app it doesn't (C6).
- *Size and info* on the phone is one link for all shared images. It opens the first of them, and a
  swipe brings the others.

## The header

- **Strip.** One small first image per listing, in the batch's order. The one on screen is ringed and
  in the middle when the strip is longer than its place, and the strip fades at an end that has more.
  The strip keeps one width, so a long batch name is cut with an ellipsis and nothing else moves.
- **Marks on the strip.** Approved has a tick, flagged a flag, an open setup question a coin for price
  and a warning sign otherwise. A listing that can't go to Etsy has the warning sign too. Pointing at
  one shows the listing's name and what the mark means.
- **Count.** *3 of 10 approved*, and under it what is waiting for the seller, in the width there is.
  One kind is said in full: *1 price to check*, *1 can't go to Etsy*. Two kinds are shorter: *1 flagged,
  1 to check*, or *1 to check, 1 not ready*, where *to check* is any setup question. When some are
  flagged, some have a question and some aren't ready, it is how many listings need the seller: *4 need a
  look*. Pointing at it shows the full list. Pressing the count opens the whole batch with names, and on
  a laptop the list of keys. Choosing a listing there closes it.
- **Setup line.** Garment, description, price, in that order, because the price is the longest and may
  change under the seller's eyes. A tick is the batch's. Amber with a warning sign is a part that
  differs. A pin is a part the seller kept.
- Each part has its label before its name: *Garment Comfort Colors 1717*. Pointing at it, or reaching it
  with Tab, opens a card under it with its file and what is in it. The card waits 0.12 s, so the pointer
  on its way to the strip opens nothing. Pressing the part opens the editor: the garment on *Variants*,
  the description at *Description Body*, the price on *Pricing*.
- *Choose again* is in the card of a part that was kept, or switched to the batch's here. On an approved
  listing it isn't there until *Undo*, because asking again would leave an approval standing on something
  unsettled.
- The line is as wide as the batch's longest from the start, and the strip has the room that is left. When
  that is under three listings' worth, the garment and description names are cut first, and the price stays
  whole.

## The first image and the wall

- The name of the image is a pill at its top left: *First image, Ivory*. On another image the pill has
  a back arrow, and pointing at it shows *Back to the first image*. Pressing it, or Esc, goes back.
- *Edit* and *Flag* are at its top right, and *Larger* at the bottom right when pointed at. Nothing
  covers the middle, where the print is, or the bottom left, where some photos name the colour. It has
  no arrow buttons: ← and → are keys, and a press on the wall shows any image.
- The image that is large at the left has a ring on the wall. The first image has the word *First* on
  the wall, or after its colour's name.
- Each image on the wall has a small flag in its corner when pointed at or focused. Pressing it flags
  that image without opening it. A flagged image has the flag always, and an amber edge.
- The order for ← and → is the wall's, row by row, then the shared images. After the last comes the
  first.
- A video on the wall is a still with *Video* on it. At the left and in the large view it plays,
  muted and looping, with its own controls. It has no *Edit* and no *Zoom*. On the last screen
  its card offers *Open in full editor*.
- *Zoom all prints* scales each image round the middle of its print until the print fills about half
  the tile's width, at most 2.1 times, and never past the photo's edge. It zooms the first image the
  same way. It turns itself off when another listing opens, because up close a print that sits too
  low looks fine.
- An image without a known print (a photo of one's own, a video, a mockup with several shirts, a
  canvas) stays whole.

## The large view

- It covers the page. The image keeps its shape, with its name and place beside it: *Plant Person, 4
  of 15*, then *Woman in an elevator, Butter*. A shared image reads *The same on all 10 listings*.
- *Edit* and *Flag* are beside the image, *Zoom* and *Close* at the top right, all images in a row at
  the bottom between two arrows.
- Space, Enter and Esc close it. The image that was large stays the one at the left.
- Focus moves in when it opens and back to what opened it when it closes.

## Title and lead

- They read as text, with a small pencil. Pressing puts the cursor where the press was. The page holds
  still while they are edited, however many lines they take: the field lies over what is under it, down
  to the window's edge, and scrolls inside after that. The batch's sizes are worked out again on the
  next listing.
- While editing, *Enter saves, Esc cancels* stands under the field, and the title shows *132 of 140*.
  Over 140 the count turns red, Enter keeps the cursor in the field, and the main button reads *Shorten
  the title first*.
- Leaving the field saves too. The pencil becomes a tick once the server has it. An emptied field is not
  saved: what was there comes back.
- Going on while a save is out waits for it, and the button reads *Saving* after 300 ms. J pressed three
  times meanwhile goes three listings on. In a field J is a letter, as every key of the page is.
- Words that can't be saved stay in the field with a red edge, the reason and *Put it back*. Going on
  tries them again, and stays when they are refused again. Typed over, the refused words come back by Esc
  first, and a second Esc puts back what the listing has.
- Leaving the review by its arrow, *Full editor* or the browser's Back saves first and then goes. *Leave
  without saving?* asks when the words can't be saved, or when the save takes more than two seconds.
  Closing the tab asks for as long as anything isn't saved.
- A listing deleted while its words are being written stays on screen until they are given up.
- A pasted line break becomes a space. The lead has a spelling check and the title doesn't.
- An empty title or lead shows *Write a title* or *Write the lead* in its place, in amber.
- Tags open in a small panel over the page's foot. × takes one out. The field to add one is there
  while there are fewer than 13. Enter adds, several between commas too, and a tag that is too long or
  already there says so and stays in the field.
- Esc or a press beside the panel closes it. The press adds what is still in the field, and does
  nothing else on the main button. A tag the server refuses is named beside the button.
- On a phone *Done* and a press beside the sheet add what is in the field. When Etsy won't take it they
  leave the sheet open with the reason, and a second press closes it. Back and the swipe down close it
  at once. The tag stays in the field either way.

## The main button and what stands beside it

- It keeps its place and width. The words change and the box doesn't.
- When it asks for words, as *Write a title first* does, it has the outline of *Next* and a pencil before
  its words. The mockup doesn't have this state. The main button is pale only while it can't be
  pressed.
- A question takes its place with two answers, each with the name and the price range under it, and
  the keys 1 and 2: *Use Standard tee, $24.99 to $30.99*, and *Keep Launch sale, $19.99 to $25.99*.
  Where the batch's can't be put on it, as for garment, the first is *Keep* and the second *Full
  editor*. Enter doesn't choose, and makes the question blink once.
- An answer has the same wait as the button: after it, neither a second press on the question nor one on
  what took its place does anything for 450 ms, *Undo* in the note included.
- A question fills the room beside it, so while one shows the note is a small bubble over it.
- A press within 450 ms of the listing, the question or a covering view changing does nothing. *Skip for
  now* has the same wait, so a double click skips one listing.
- A click with the mouse leaves no button focused, so Enter always means the main button.
- A held key doesn't repeat Enter. ← → J and K do repeat.
- While images are still loading the button has the words *Loading images* after 300 ms, in the same
  box, and a press does nothing.
- The note beside it is one line and is announced to a screen reader. It is empty while the title or
  lead is being edited.
- After *Undo* the listing is on screen again, not approved.

## Keys

| Key | Does | Where |
|---|---|---|
| Enter | presses the main button | a listing |
| F | flags the image on screen, or takes the flag off | a listing, the large view |
| 1, 2 | the first or second answer | while a question shows |
| Z | zooms all prints, or shows whole shirts | a listing, the large view |
| ← → | previous, next image | a listing, the large view |
| Space | opens the large view, or closes it | a listing, the large view |
| J, K | next, previous listing in the batch, whatever its state, going round | a listing |
| Esc | closes what is open, else back to the first image | everywhere |
| ? | opens the whole batch with this list | a listing |

They are on the laptop layout. None works while the cursor is in a field, with Ctrl, Alt or ⌘ held, or
when something covers what it would change. Enter and Space on a button that has the focus press that
button. The app's own search, Ctrl K, isn't in the review.

## The last screen

- Cards at the left where the first image was, approved listings at the right where the wall was. With
  nothing held back the approved ones take the whole width.
- Cards are in the batch's order. When they don't fit, their column scrolls and fades at its end.
- Pressing a card's image opens it in the large view. Pressing *See the listing* opens the listing with
  the flagged image at the left.
- *Approve* on a card moves the listing to the approved ones. The card goes, the count changes, and
  focus goes to the next card or the button.
- *Remove flag* turns the card into *Flag removed* with *Approve* and *Put the flag back*. That lasts
  while the page is open. After a reload it reads *Nothing flagged*.
- *Approve* on a card with an open question reads *Pick a price first*, and pressing it makes the
  question blink.
- A press on *Send* within a second of the last approval does nothing, because *Approve and finish*
  was in the same corner.
- Enter shows *Enter doesn't send. Click the button when you're ready.* for four seconds.
- With everything approved, the arrow and the button are what is left to press. Pressing an approved
  listing opens it, and its button reads *Finish*.

## Edit, and coming back

- *Edit* on a laptop opens the editor's Images tab with that image shown and *Adjust position* on, so
  the print can be moved at once. The page opens scrolled to that image, with its buttons under it, and
  scrolls by itself only that once. On a phone it opens that image's page, adjusting too.
- *Adjust position* starts on for that image alone, and only on that visit: another image, another tab
  and a reload find it off. An image whose print can't be moved opens as on any visit, and so does one
  whose template is still being prepared, until it is ready.
- *Edit image* stays beside the switch while it is on, which it doesn't in the editor opened any other
  way. *Applies to all 5 … colours* has its own line under the buttons, so they stay where they are.
- The preview keeps that image while the pointer crosses the list of templates on its way to those
  buttons. A template under the pointer is shown, as on any other visit, once the pointer has been over
  the preview's side of the page or something was pressed.
- A second *Back to review* stands beside those buttons, so a print is moved and left without
  scrolling. When the change can't be saved, the reason shows at the bottom of the window. The editor
  opened any other way has neither, and opens at its top as before.
- The editor's way back reads **Back to review**. It saves first, as *Back to batch* does, and opens
  the same listing with the same image on screen, or the last screen when *Edit* was pressed there.
- The way back survives a reload, and going from image to image or tab to tab in the editor.
- The changed picture is drawn when the review shows again. While it is on its way, its place shows
  the usual loading state and never the old picture.
- A flagged image that was edited reads *Image changed* with a check: under its name at the left, and
  under *Edit* and *Flag* in the large view. The wall says *Changed* on it, and the large view's row
  has the check. It goes when the listing is approved or the image is flagged again.
- The browser's Back does the same as *Back to review*.

## On a phone

- **Header.** The arrow back, the listing's name, and the count, which opens the batch as a sheet.
- **First screen.** First image, title, lead, the setup as three short lines, then *13 tags*, *Size and
  info* and *Full editor*. *See all images* takes the seller to the start of the other images, and
  each press after that goes on by a screen less 60 px.
- **Wall.** Photos and the video three to a row, then colours five to a row with their names.
  The colours start half zoomed, because they are the first image recoloured and what is left to see
  is how the print reads. *Zoom all prints* brings everything close, and turns off with the listing.
- **Undo** is a button beside the main one that names what it takes back. It stays until the images
  are asked for or the page is scrolled more than 24 px, instead of for eight seconds.
- **Flagged.** The button still walks through the images, with *Held back until it's fixed* beside it,
  and then reads *Next*.
- **No title or lead.** The button is *Write a title first*, with *Skip for now* beside it. The walk
  through the images begins once the words are there.
- **Setup.** A press anywhere on the three lines opens a sheet with what each part is, and under each
  *Open in the editor* and, where it applies, *Choose again*. The lines stand too close together to be
  three buttons.
- **An odd price** is asked after the images.
- **One image.** It fills the width, a swipe or a press on the row below brings another, and *Done*
  closes it. The image counts as seen.
- Every control is at least 44 px high. The page keeps clear of the notch and the home bar.
- *Back*, the phone's own gesture included, closes a sheet or an image before it leaves the review.

## Sizes

- The laptop layout is for windows at least 940 px wide. It was checked at 1280 x 720, 1366 x 768,
  1440 x 790, 1440 x 900 and 1920 x 1080. In a window under 640 px high the page scrolls and the
  header and the button stay.
- From 701 to 939 px, and on a tablet, the phone layout stands in a column 600 px wide.
- A phone held sideways has the phone layout, with the first image no higher than the window less the
  header and the button.
- On a laptop two colours stand under each photo, so a colour is a little under half as wide. The mockup
  had them nearly as large as the photos, and the first version made them larger in a low window. The
  seller asked for small colours and large photos on 2026-12-25, after trying it on their own batches.
- With eight photos and eight colours, the first image, a photo and a colour are about 412, 192 and
  92 px wide at 1280 x 720, 564, 194 and 93 at 1440 x 900, and 764, 264 and 128 at 1920 x 1080. Colours
  don't go under about 70 px.
- On a phone the photos are three to a row and the colours five, 65 px at 390 px wide. They start half
  zoomed, so the print is about as large as on a photo. *Zoom all prints* and a press bring it closer.

## Reading it without seeing it

- The page's heading is the listing's name on a phone, and the batch's on a laptop, where the listing
  on screen is announced as it opens: *Slow Mornings, 5 of 10*. So is another image at the left:
  *Woman at a cafe, Ivory. Slow Mornings, 5 of 10*.
- The strip and the whole batch are lists of buttons named by the listing and its state: *Plant Person,
  flagged*. The one on screen is `aria-current`.
- Flag is a toggle button with its state. The setup question is a group named by its question.
- When a listing opens, focus goes to the page's start without a visible ring, so Tab begins at the
  header and Enter still means the main button. When a title or a lead was written, *Title saved* or
  *Lead saved* is announced and Tab goes on from there.
- Everywhere else the focus has a ring. It is dark on the listing and the image that are ringed
  already, and has a light ground of its own on a photo.
- Every state has a word or a sign as well as a colour.

## States the mockup doesn't show

| State | What shows |
|---|---|
| Opening the review | The app's loading line in place of the listing. Then the listing with its images' places, each filling in as it loads |
| An image that fails | Its place says *Didn't load* with *Retry*. The listing can't be approved until it loads |
| Layers that can't be drawn | The plain mockup with the message the Images tab gives, and it counts as not loaded |
| A listing with no images | *No images yet* at the left, and the blocking problem beside the button |
| A listing with one image | No wall. On a phone the button goes straight to *Approve and next*, after *Read the rest* where the words don't fit |
| A batch with no colour images | The wall has no second part, for every listing alike |
| Every row still drafting | *Nothing to review yet. 10 are being drafted.* and the way back |
| Some rows still drafting | *2 still being drafted* under the last screen's heading. The page updates by itself |
| A deploy of the batch running | Its status in *Send*'s place, as on the batch page |
| An approved listing with nothing new to send | It counts as approved and *Send* leaves it out |
| A flag refused because the image is gone | The page reads the listing again and says *That image isn't in the gallery any more* |

## The batch page

- **Laptop.** *Review 7 listings* is the filled button. *Deploy approved* is outlined for as long as a
  listing isn't approved, and filled after. With none left, *Review* is the outlined one.
- **Phone.** The same button is first in the sheet over the batch's picture, full width.
- With no reviewable listing the button isn't there.
- A flagged listing has a **Flagged** chip beside *Approve*, and on its phone card. Pressing the
  chip opens the listing in the review with the flagged image on screen.
- The table, the swipe on a phone's card and everything else on the page stay.
