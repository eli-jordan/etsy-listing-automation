# Reviewing a batch of listings: how the design was agreed

All four reviewers (Codex, Gemini, Claude Fable, Claude Sonnet) score the final design above 9 out of 10 for both visual appeal and ease of use. It took 15 rounds. Codex ran out of quota after round 10 and came back for the last one. Every score is in [scores.md](scores.md).

| Reviewer | Looks | Ease |
|---|---|---|
| Codex GPT-6.3 Astra | 9.4 | 9.2 |
| Gemini 4 Neon | 9.5 | 9.5 |
| Claude Fable 5.2 | 9.4 | 9.4 |
| Claude Sonnet 5.6 | 9.4 | 9.4 |

![The final review screen on a laptop](screenshots/final-listing.webp)

## Not confirmed by the seller yet

The brief was written while the seller was away. If one of these is wrong, the design changes.

- A bad image is flagged and the review carries on. The listing is held back and fixed at the end.
- Approving sends nothing. One button on the last screen sends the approved listings to Etsy as drafts, even while others are held back.
- The size guide and info card come from the listing template, so they are changed there, once for the whole batch.
- Title and lead can be edited in place. Everything else opens the full editor.

## How a review goes

The left column is the listing as a shopper meets it: first image, title, lead. Every other image is on one wall, in the same place on every listing. The garment, description and price are one line under the batch's name, with a tick when they match the batch. Enter approves and brings the next listing.

F flags an image, and F again takes the flag off. The left and right arrows step through the images. A price that differs from the batch turns amber, and one has to be picked before the listing can be approved. On the phone, one tap brings every image, and the button only offers Approve once all of them have been on screen.

| Flagging | A price that differs | Last screen |
|---|---|---|
| ![A flagged image](screenshots/final-flagged.webp) | ![A listing whose price differs](screenshots/final-price.webp) | ![The last screen with one listing held back](screenshots/final-last-screen.webp) |

| First screen | All images | Flagging | Price | Last screen |
|---|---|---|---|---|
| ![Phone, first screen](screenshots/final-phone.webp) | ![Phone, all images](screenshots/final-phone-images.webp) | ![Phone, flagging](screenshots/final-phone-flag.webp) | ![Phone, price question](screenshots/final-phone-price.webp) | ![Phone, last screen](screenshots/final-phone-last-screen.webp) |

## The variations

### How to go through a batch

One listing at a time. All four picked it in round 1. In the list, images were too small to judge. Three passes made the seller visit every listing three times.

| One at a time, looks 7.5 to 8.5 | The whole batch as a list, 6.0 to 7.2 | Images, then words, then setup, 6.5 to 7.8 |
|---|---|---|
| ![Round 1, one at a time](screenshots/round-01-one-at-a-time.webp) | ![Round 1, a list](screenshots/round-01-contact-sheet.webp) | ![Round 1, three passes](screenshots/round-01-three-passes.webp) |

### What each reviewer would build

Fable's proposal became the base, because the words sit right under the first image. Codex and Sonnet both had a button that shows every print close up. Gemini and Sonnet made the size guide and info card small, since they never change. In round 3 all four preferred the merged layout to their own.

| Fable | Codex | Gemini | Sonnet |
|---|---|---|---|
| ![Fable's proposal](screenshots/proposal-fable.webp) | ![Codex's proposal](screenshots/proposal-codex.webp) | ![Gemini's proposal](screenshots/proposal-gemini.webp) | ![Sonnet's proposal](screenshots/proposal-sonnet.webp) |

### Where "What is wrong?" goes

Nowhere: the seller chose a flag with no reason, on 24 December 2026, after seeing the agreed version.

The reviewers had settled on asking beside the picture. Under it, the question cost the first image up to 110 px. On it, the question covered the collar, which is what "too low" is measured from. Beside it, two small photos were covered until the question was answered, and never the image being judged.

| Round 7, under | Round 8, on the shirt | Rounds 10 to 15, beside |
|---|---|---|
| ![Under the picture](screenshots/round-07-flag-under-the-picture.webp) | ![On the shirt](screenshots/round-08-reasons-on-the-shirt.webp) | ![Beside the picture](screenshots/round-10-reasons-beside-the-picture.webp) |

## Turned down, and the reviewers agreed

| Asked for | Why not |
|---|---|
| Show how Etsy crops the first image | Etsy search thumbnails are square now, according to sellers. There is no crop to show. |
| Fill the empty space under a listing with five colours | Every image would move from listing to listing. |
| Make Send the filled button while a listing is flagged | The filled button is the next useful step, and that is fixing the image. |
| Bigger phone photos, two across | Three across shows every image after one tap. Two needs a second tap on every listing. |
| Hold back all ten when the size guide is wrong | It is one picture in the template. "Edit in the template" fixes it for all of them. |

## What the scores don't say

- The scores are for the version that asked why an image was flagged. The seller's change and a few small ones came after and are not scored. One fixes a real bug that only Codex caught: opening the first image at full size showed the video. They are listed at the end of [scores.md](scores.md).
- These are four AI models looking at screenshots and code. Nobody has reviewed a real batch with it.
- From round 12 on, reviewers also got the last round's reviews, scores included, to check the answers. That may have pulled the scores together.
- The shirts are stand-ins, printed with artwork drawn for this.

## For whoever builds it

- Names in the setup line are short in the fixtures. Real garment, template and pricing plan names need an ellipsis, and the strip of listings needs a fixed width so that long names can't move it.
- The arrows in the large view sit at the ends of the row of images, so they move when the number of images changes.
- On the phone, a price picked on a listing that is also flagged gets no confirmation of its own. The setup line shows it.

The design is on the `batch-review` board of the canvas (`npx marver dev` in `src/ui`), and every round is on `archive`.
