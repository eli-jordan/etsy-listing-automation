# Phone listing editor — interactions

The UI interactions companion to the [specification](spec.md). Each heading
names the prototype frame it follows (`listing-editor-phone/<frame>` on
branch `prototype/listing-editor-phone`; screenshots in
[`screenshots/`](screenshots/)). The prototype fixes what is on a screen and
what a tap does. Its looks give way to the app's phone UI (spec, _Consistency_).

## The listing page — `listing`

- **Hero.** `GlassDetail`'s hero, full bleed under the pinned buttons. It shows
  the gallery in order. A sideways swipe moves between pictures through a
  `src/phone/` module, and dots plus an "n/N" pill show where you are. The
  video plays muted inline (`MutedClip`). A tap opens the Lightbox at that
  picture.
- **Pinned left:** Back (`BackLink pinned`), to the Listings list, or to the
  batch when opened from one.
- **Pinned right, round glass buttons, icon only, each with an accessible
  name:**
  - **Mark reviewed:** the existing review toggle (`ReviewButton`). When on,
    it is filled.
  - **Deploy:** `DeployControl`'s states as icons. Deploy (accent fill),
    Deploying (spinner), Deployed (check) and Failed (warning) all open the
    deploy screen. A listing never saved (no name) has no Deploy.
  - **⋯:** `HeadMore` with the editor's actions.
- **Sheet:**
  - the title, edited in place as `EditableName` does today;
  - a row with the status tag, Custom when the listing is custom, and the save
    state;
  - "n of m sections ready" with a thin bar, where a section is ready when it
    has no blocking issue;
  - the issues banner, folded, whose Fix opens the section;
  - the section rows.
- **Section row:** an icon, the name, a one-line summary, and a strip of small
  pictures where the prototype has one:
  - Design: the design thumbnail(s);
  - Variants: colour dots;
  - Listing images: the first thumbnails.

  An amber dot or count marks warnings, and the row opens its section. The
  summaries:

  | Section         | Summary line                                                                |
  | --------------- | --------------------------------------------------------------------------- |
  | Design          | "One design", "Light & dark designs", or "Designed per order · N samples"   |
  | Variants        | "N of M colours · S–3XL" (the size range from the garment)                  |
  | Pricing         | the price range and currency, plus the plan's profit word when there is one |
  | Listing images  | "N images", plus "· N to look at" when the review counts some unseen        |
  | Listing details | the title's start, or "AI suggestions waiting" while a proposal waits       |
  | Customisation   | "N questions · style brief set" or "Set up"                                 |
  | Buyer messages  | "N messages"                                                                |

- **Section screen.** It fills the screen, with a bar showing ‹ Listing (or
  ‹ Template) and the section's name. It has its own history entry, so the
  phone's Back gesture closes it. The section's content is the desktop tab's
  component in its phone layout. Edits save as they do today, and the save
  state shows in the bar.

## Slideshow and Edit — `slideshow-edit`

- The Lightbox, opened from the hero, swipes with `useCarousel` and dismisses
  with a pull down, as it already does.
- On a phone, **Edit** (a pencil labelled Edit) sits where the zoom hint is.
  It is on every picture but the video.
- Edit opens the image page _above_ the Lightbox, which stays mounted under
  it. The page's back control reads **‹ Slideshow**. Going back returns to
  the Lightbox on the same image, found by its identity rather than its old
  index, and the edit shows straight away.
- On the desktop, the Lightbox has no Edit unless a caller passes `onEdit`.
  This feature passes it on phones only.

## Design — `design-one`, `design-light-dark`, `design-per-order`

- At the top, the source is chosen between **One design** (or light & dark)
  and **Designed per order**, the desktop's `DesignSource`, with its confirm
  before a listing turns custom and its lock once a custom listing is live.
- **One design:**
  - the file on a shirt;
  - a tap on a colour chip below shows it on that colour;
  - **Change** opens the picker.
- **"Different designs on light & dark shirts" switch:** two slots, On light
  shirts and On dark shirts.
  - Each slot shows its file on the lightest light colour or the darkest dark
    one, and lists the colours it prints on.
  - An empty slot that some colour needs is flagged, saying which colours
    need it.
  - Change on a slot opens the picker for that slot.
- **Picker:**
  - a phone sheet (`PhoneSheet`) with the recent designs drawn on the slot's
    shirt colour;
  - a search;
  - **Upload PNG**.

  It is the desktop's `ArtworkPicker` laid out for the phone.

- **Designed per order:** the custom listing summary (style reference,
  questions, samples). An unset custom listing shows the set-up list, whose
  items open the Customisation section.
- **Listing template — `template`:** a note that each PNG in a batch brings its
  own design, at least `W × H` (the template's design minimum). It also has
  the preview-design choice the desktop's `DesignSelect` offers.

## Variants — the round-4 colour slideshow (in `listing` › Variants)

- At the top, a slideshow of colour slides, one per colour of the garment.
  Each slide shows the listing's first variation mockup (or the shirt) in that
  colour, with nothing over the photo.
  Swiping uses `usePager`, and a slide waits for its picture to decode before
  it slides in.
- **Swatch rail:** every colour the filter (All, Dark, Light, On) lists, the
  shown one ringed and the ones on sale checked. Tapping a swatch shows its
  colour; tapping the shown colour's swatch puts it on or off sale. The line
  above the rail says so for the colour shown ("tap navy again to put it on
  sale"), beside the colour's tags (own design, tone).
- Below come the garment, size and shade controls the tab already has.
- Turning a colour off that has images with layers still asks first, as on
  the desktop.

## Listing images — `images`

- A list of rows, one per gallery item: thumbnail, name (template · colour, or
  the file's name), a line (Thumbnail, Video, Size guide, N layers, Sample
  proof), the ◆ Swatch chip where it applies, and the ⋮⋮ handle on the right.
- The video's row has a small dark round ▶ bottom left on its picture, the
  listing page's video ▶ as a badge, beside its "Featured · shown 2nd" chip.
- Above the list: "Add image", which opens the existing add-media flow on a
  phone. Under it is one line, "Swatches from _Template_", when a template is
  the swatch source.
- **Adding from a mockup template** (seller review 3): a tap on a template in
  the add-media sheet closes the sheet and opens the _Add image_ screen
  (`/listings/:name/images/+<template>`). It looks like the image page: the
  template drawn with the listing's design on the picked colour, a
  _Mockup template_ card holding the image page's colour picker (the first
  colour the gallery lacks is picked; colours already in the gallery are
  marked and can't be picked), and **Add to gallery**, which adds that one
  image and opens its page in place of the add screen. Back from either goes
  to the list.
- **Drag:** press the handle and drag. The row follows the finger without
  re-rendering. The other rows slide aside with a short transition, and
  pressing near the top or bottom edge scrolls the list. On release the row
  settles into its slot in 160 ms, then the order commits through
  `mediaEdits.reorder`. A refused drop slides back. A tap on the row (not the
  handle) opens the image page. Reduced motion moves rows without animating.
- Swiping a row left (not from the handle; the first movement locks the
  direction, so a vertical drag scrolls) reveals a red round **Remove** at its
  right (`SwipeReveal`, as Orders' cards). A tap on it removes the image; a
  swipe back, a tap on the row or a press anywhere else covers it again, so one
  row is open at a time. Tab and a screen reader reach each row's Remove, and
  focusing it slides the row open. No confirm, as the desktop reel's remove.
- Under the counts the list says only what to do at Etsy's 20-image limit; no
  "drag to reorder" hint (seller review 4).
- The list still reports issues on their rows (the amber marker the reel
  shows).

## Image page — `image-page`

- Full screen, headed like a section's screen (`PinnedScreen`): the round glass
  Back pinned top left ("Back to Images", or "Back to Slideshow"), "Image n of N"
  in the section bar's type, and the ⋯ pinned top right (`HeadMore`), whose
  one action is a red **Remove image** (seller review 4).
- The picture at full width. A sideways swipe on it steps to the neighbouring
  image (`usePager`); a tap opens the slideshow (the Lightbox) at it. When it
  has layers, a tap on a layer's box selects it and a drag moves it,
  committing x/y on release; neither pages nor opens the slideshow.
- No Place in the gallery card: the list reorders (seller review 4).
- **Cards** (the `PANEL` style):
  1. **Sample** (custom listings): the made-up orders as cards, each with its
     proofs, the chosen one marked. This is the desktop's sample choice.
  2. **Layers:** the image's values, which is the content of today's
     `ImageValuesSheet` moved into the page.
  3. **Mockup template** (a mockup image): the template's name; **Colour**,
     one chip per listing colour with this image's colour picked, a tap
     changing this image to that colour in the same gallery place (seller
     review 3; a colour the template already has its own image in is marked
     "in gallery" and can't be picked); **Adjust position** (the desktop
     switch's words), turning on the existing Position mode in place
     (seller review 5): the picture becomes the Position stage, its swipe
     and slideshow tap held off, and the card holds Reset to template and
     **Done**; and the **Use for Etsy colour swatches** switch
     with one line explaining that it adds the missing colours. Position and
     the switch apply to every colour of the template.

## Listing details — `details-ai`

- Fields as today: title, tags, description and section, laid out for the
  phone.
- **AI Mode:** the existing control. While a proposal waits, a summary card at
  the top lists what is waiting (Title, Tags, Opening paragraph), each a link
  that scrolls to its field. The choices sit under each field, as the desktop
  review shows them.
- **Related listings:** the market snapshot's phrases as `Segmented` tabs or
  chips. Under each phrase are its listings, each with a thumbnail, title,
  rank and stats. A tap opens a sheet with that listing's tags; the ones this
  listing already shares are marked, and each of the others has an Add. The
  "shared" count updates live.

## Listing templates — `templates`, `template`, `template-from-listing`

- **Templates page:**
  - one card per template: its fanned gallery, garment, colours, price range,
    and "Used by N batches" linking to the filtered Batches page;
  - Start batch on the card;
  - ⋯ (Clone, Delete) by long press or the card's actions, as `ListCard` does;
  - a tap opens the editor.
- **Template editor:**
  - the same page as a listing, with the name edited in place and a "Listing
    template" tag;
  - right pins: Start batch (round, accent) and ⋯ (Clone, Delete);
  - sections: Design, Variants, Pricing, Listing images and Listing details,
    with no AI Mode.
- **From a listing:** ⋯ › Create listing template opens the existing new-template
  route on the phone. That is the unnamed template editor, saying what was
  copied and what was left out, as the desktop does today.
