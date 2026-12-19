# Phone listing editor — specification

Written 2026-12-19. Status: approved for implementation (seller, 2026-12-19:
"close enough to start the implementation"). The [interactions
document](interactions.md) owns screen behaviour; the [plan](plan.md) owns the
delivery sequence.

## Why

On a phone the listing editor is the desktop editor squeezed into a column: a
design strip on top, a strip of six section tabs, then a tab swiped
sideways. Reviewing a draft before publishing is awkward. The pictures are
small, changing a colour hides what it looks like, and reordering or adjusting
images happens in a reel built for a mouse.

The seller worked through seven rounds of a phone prototype on the marver
canvas. The decisions below are the result.

## Sources

- The clickable prototype is on the local branch `prototype/listing-editor-phone`
  (commit "prototype: phone listing editor, rounds 1-7"). Its scene is
  `src/ui/design/scenes/listing-editor-phone/` (round 7); rounds 1–6 are the
  `listing-editor-phone-vN` snapshots. Read a file with
  `git show prototype/listing-editor-phone:src/ui/design/scenes/listing-editor-phone/<file>`.
  Its `_brief.md` lists what each round changed.
- [`screenshots/`](screenshots/) holds every round-7 frame as the canvas
  renders it, plus the tap-through sheets of rounds 5–7.

**The prototype fixes structure, wording and interaction, not looks.** Its
styling doesn't match the app's phone UI, so where they differ the app wins.
The hero is drawn the way the order page draws it, the viewer is the app's
Lightbox, a sheet is a `PhoneSheet`, the ⋯ menu is `HeadMore`, and so on. See
*Consistency* below.

## Scope

Phone only: `PHONE_QUERY` (upright, and held sideways). The desktop editor is
unchanged and must stay pixel-identical. Listings (stock and custom) and
listing templates both use the editor.

### Requirements

**R1 — The listing page.** A phone opens a listing on a detail page laid out
like the order page (`GlassDetail`). It has:

- the listing's gallery as the hero, swiped sideways, with a position count;
- Back pinned top left;
- round icon buttons pinned top right: Mark reviewed, Deploy and ⋯;
- under the hero, a sheet with the listing's title, status and save state, and
  the issues banner;
- the list of sections. Each row has an icon, the section's name, a one-line
  summary and an issue badge. Tapping a row opens the section.

**R2 — Section names match the desktop.** Design (first), Variants, Pricing,
Listing images and Listing details. A custom listing adds Customisation and
Buyer messages. Design is a section on the phone. On the desktop it stays the
strip above the tabs.

**R3 — Deploy opens the existing deploy screen.** The round Deploy button does
what the desktop's Deploy does: it flushes pending edits, then opens
`/listings/:name/deploy`. While a run is in progress, or once it has deployed
or failed, the button shows that state and still opens the same screen. The
prototype's deploy sheet is not the design.

**R4 — ⋯ is the app's popover.** It is `HeadMore` with the editor's existing
actions: Rename, Duplicate, Create listing template, Delete, and the rest the
desktop's head offers. It is not a bottom sheet.

**R5 — The slideshow is the Lightbox.** Tapping the hero opens the app's
`Lightbox` at that picture. The Lightbox gains an **Edit** action on every
picture except the video. Edit opens that image's page. Its back control reads
"Slideshow" and returns to the Lightbox on the same image, wherever the edit
moved it, with the change drawn.

**R6 — Design section.** It offers one design, or "Different designs on light
& dark shirts" (the desktop artwork map, ADR-0053). Each slot lists the colours
it prints on, and is flagged when it is empty but needed. Change opens the
design picker: recent designs shown on that slot's shirt colour, a search, and
Upload PNG. "Designed per order" turns a listing custom after a confirm. A
custom listing that is live can't switch back. That rule and its wording come
from the desktop's `DesignSource`.

**R7 — Variants section.** It is a slideshow of the listing's colours, each
slide showing the design on that colour. A rail of colour swatches under the
slide is the one colour picker: the swatches of colours on sale carry a check,
tapping a swatch shows its colour, and tapping the swatch of the colour shown
puts it on or off sale. The filter's All and On counts say how many colours
are on sale. The garment, sizes and shade controls the desktop tab has stay in
the section.

**R8 — Listing images section.**

- The gallery is a list: a thumbnail, a name, a line about the image, and a
  ⋮⋮ handle.
- Dragging the handle reorders the list smoothly. The finger moves the row,
  the other rows make room, and the list scrolls at the edges. A drop the
  gallery rules refuse (the video stays second, for example) snaps back.
- A row for a mockup template that supplies Etsy's colour swatches shows a
  ◆ Swatch chip, and the list carries one line saying which template that is.
- Tapping a row opens the image's own full-screen **image page**. It has:
  - A sideways swipe on the picture pages through the gallery, a tap opens the
    slideshow, and the head's ⋯ removes the image. The list reorders, and its
    rows swipe left to a Remove.
  - **Sample:** on a custom listing, which made-up order and proof this image
    shows (the desktop's sample choice).
  - **Layers:** the values in its layers (the phone's Values sheet today).
    Tapping a layer on the photo selects it, and dragging moves it.
  - **Mockup template:** which of that template's colours are in the gallery
    (add or remove each), Adjust position (the existing Position mode), and the
    **Use for Etsy colour swatches** switch. Turning the switch on makes this
    template the only swatch source and adds its photo in every missing colour
    (`mediaEdits.toggleSwatchSource`, as the desktop does).

**R9 — Listing details section.**

- When AI Mode has suggestions waiting, a summary card at the top names them
  (title, tags, opening paragraph). The choices sit under each field, using
  the AI Mode review the desktop has.
- **Related listings** shows the market snapshot the desktop's
  `MarketListingsPanel` shows: the Etsy search results per phrase, with rank.
  Tapping a listing shows its tags, and any of them can be added to this
  listing's tags.

**R10 — Listing templates use the same editor.**

- The round Start batch button takes the place of Mark reviewed and Deploy,
  and opens the existing new batch flow for that template.
- ⋯ holds Clone and Delete.
- The name is edited in place, as on the desktop.
- The Design section says each PNG in a batch brings its own design, with the
  template's minimum size, and keeps the desktop's preview-design choice.
- There is no AI Mode and no related listings.
- Variants shows the colours on bare shirts, or the preview design.

**R11 — Create listing template from a listing** works from the phone's ⋯,
opening the new template as the desktop does.

**R12 — Listing templates page on a phone.** One card per template, in the
style of the app's phone lists, with Start batch. ⋯ holds Clone and Delete,
and a tap opens the template in the editor.

### Consistency

These rules come from the seller's instruction to keep the design and its
interactions simple, consistent with the phone UI that exists, and free of
duplication.

- **C1** The hero is `GlassDetail` (`src/ui/src/phone/GlassDetail.tsx`), as on
  the order and batch pages. Pinned Back and ⋯ come from `BackLink pinned` and
  `HeadMore`, and raised groups use `PANEL`.
- **C2** The viewer is `components/Lightbox.tsx`, extended. There is no second
  photo viewer.
- **C3** A section mounts the component the desktop tab mounts (`VariantsTab`,
  `PricingTab`, `ImagesTab`, `DetailsTab`, `CustomisationTab`,
  `BuyerMessagesTab`, the artwork strip), and phone differences are phone
  branches inside it. There is no phone copy of a tab's logic.
- **C4** Every gesture goes through a module in `src/phone/`, as
  `src/ui/AGENTS.md` requires. The handle drag is a new module there, not code
  in a page.
- **C5** Buttons, switches, chips, sheets, alerts and empty states are the
  shared ones in `components/ui/` and `phone/`. The prototype's own CSS is not
  ported.

## Out of scope, or open

- **O1** *Your shop* related links (linking up to three of the seller's own
  listings at the end of the description) appeared in round 5 as the
  prototype's own idea. The app has nothing for it, and it needs its own
  decision about how the links are written into the description. Not built.
- **O2** Whether a custom listing can make a listing template. Unanswered.
  The phone follows whatever the desktop allows.
- **O3** Per-colour design overrides on the phone. Unanswered. The Design
  section reuses the desktop artwork strip, so the phone gets whatever that
  strip offers, and nothing new is designed for it.
- **O4** The prototype's Start batch sheet (pick PNGs on the phone). The
  existing new batch flow is used instead.

## Acceptance

1. On a 390×844 phone, a listing opens to the hero, the round buttons and the
   section list. Each row opens its section, and Back returns to the list.
2. Deploy opens `/listings/:name/deploy` after pending edits are written.
3. The hero opens the Lightbox at the swiped-to picture. From there, Edit then
   moving it first then Slideshow returns to the same image, now first.
4. Images reorder by handle drag on a touch device, and a refused drop snaps
   back.
5. The swatch switch on a template's card sets the swatch source and adds the
   missing colours, exactly as the desktop toggle does.
6. A listing template opens in the same layout with Start batch, and has no AI
   Mode.
7. The desktop editor's style snapshot is unchanged.
