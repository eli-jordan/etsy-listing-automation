# Reviewing a batch: technical design

How the [spec](spec.md) is built. File names are as of commit `055f35b3`. Paths under `core/` and
`server/` are in `src/etsy_listings/`, and `pages/`, `hooks/`, `shell/`, `phone/`, `components/` and
`telemetry/` are in `src/ui/src/`.

No ADR comes with this. Approval keeps its meaning and its storage, deploying is untouched, and every
new piece can be taken out again.

## What a batch row remembers

`BatchRow` (`core/batches/records.py`) gets two fields. Rows are JSON in `state.db`'s `batch_rows`, so
a default is all an old row needs. There is no migration, and an older app ignores the fields.

```python
class ImageFlag(BaseModel):
    image: str               # the gallery entry's id, or a file's ref
    version: str | None      # the picture's version when it was flagged

SetupPart = Literal["garment", "description", "pricing"]

class SetupAnswer(BaseModel):
    choice: Literal["batch", "listing"]
    had: dict[str, Any]      # the listing's own fields for this part when it was answered, as the file has them

flags: list[ImageFlag] = Field(default_factory=list)
setup: dict[SetupPart, SetupAnswer] = Field(default_factory=dict)
```

`reviewed` keeps its name and stays the one stored approval. The store keeps it and `flags` apart, so
no caller has to:

| Change | Effect |
|---|---|
| `BatchStore.flag(batch, row, image, version)` | adds the flag, sets `reviewed` to false |
| `BatchStore.unflag(batch, row, image)` | drops the flag, leaves `reviewed` |
| `BatchStore.review(..., reviewed=True)` | clears `flags` |
| `BatchStore.mark_deployed(listing)` | clears `flags` as well as setting `reviewed` |
| `BatchStore.drop_flags(listing, images)` | drops the flags of images that left the listing's gallery |
| `BatchStore.answer(batch, row, part, answer)` | sets or drops one answer, leaves the rest |

Each of these goes through the batch's lock. Those that name a row refuse one that isn't `reviewable`,
as `review` does.
A renamed listing keeps its row, so nothing follows a rename. The docstring on `reviewed` says that
only Mark needs review clears it, and changes with this.

`BatchRowDetail` (`server/api/schemas.py`) extends `BatchRow`, so it must leave `flags` and `setup` out
(`exclude=True`, as it does `sha256`). It gains `flagged: bool` for the batch page: true while a flag
holds the listing back, so a listing whose flagged images all changed is an ordinary one again.

## Flags against the gallery

A flag names its image, not a position, so reordering doesn't move it. What the review shows is worked
out on each read:

| Now | State |
|---|---|
| The image isn't in the gallery | left out of the answer |
| Its version is the one stored | flagged: holds the listing back |
| Its version is another | changed: the listing waits for Approve, and the answer lists the image as changed |

An edit in the app that takes an image out of the gallery drops its flag then (`change_listing`),
so an image put back later, under the same id, isn't flagged. A `listing.yaml` edited by hand isn't
noticed, which is why the answer leaves such flags out as well.

An image's version is its `PictureVersions` value for a mockup or canvas, `layered` when there are
layers and `scene` when not (`core/application/picture_versions.py`). It changes with everything the
picture shows and nothing else. For a file it is a digest of `file_version(path)`. Two images with the
same file ref share a flag.

Flagging an image that isn't in the gallery is a 404. Flagging one that is shared is a 409. Taking a
flag off never fails for the image: one without a flag, or gone, changes nothing.

## Setup

`Batch.template` is the frozen listing-template document, and it is what the batch's setup means. The
listing template's current document isn't read.

| Part | Fields compared | Name | About |
|---|---|---|---|
| garment | `garment_profile` | the blank's brand and model (`str(profile.blueprint)`), or the profile's own name when it can't be read | |
| description | `etsy.description.ref`, `etsy.description.text` | the ref's file name, *Own text* (*Batch's text* in the listing template), or *Lead only* with neither | |
| pricing | `pricing_plan`, `prices`, `price_overrides` | the plan's name without a `-<garment profile>` at its end, or *Own prices* (*Batch's prices*) | lowest and highest from `pricing_summary` and `price_overrides` |

A part that differs never has the batch's name, so *Use* and *Keep* can't read the same. A garment then
goes by its profile's own name, and a description by its file. A price goes by its plan's whole file name
when the plan is another. With the same plan it is *Colour prices*, *Own prices*, or *Plan prices only*
when it is the batch that adds to the plan.

Compare validated models, not raw YAML, so a missing key and its default are the same. The lead isn't
part of the description's comparison.

A part is `same`, `open` or `kept`. It is `kept` while the stored answer is `listing` and the listing's
values still equal `had`; after any change it is `open` again. `offer_batch` is false for garment, and
for pricing while the garment differs.

`PUT …/setup` takes `{part, choice}`:

- `batch` writes the frozen template's fields for that part and then stores `had`. If the listing
  refuses them, the answer isn't stored. Where `offer_batch` is false it is a 409.
- `listing` stores `had` and changes nothing in the listing.
- `ask` drops the answer. After `batch` it first puts `had` back, unless that part of the listing has
  changed since.
- `batch` and `listing` on a part that is the batch's already change nothing, so a second press doesn't
  lose the `had` that *Undo* needs.

`batch` and `ask` replace all of a part's fields at once: a field the other side leaves out is removed.
A patch can't do that, and `edit_listing` merges `etsy` one level deep only, which would lose the lead. So
`edit_listing` is now a patch on top of `change_listing` (`core/application/listing_edits.py`), which
takes a function from the old document to the new one and runs it under the listing's lock.

Take the batch's lock before the listing's document lock, the order `following_rename` uses.

## The review's one answer

`GET /api/batches/{batch_id}/review` returns `BatchReview`. The core half is a new module,
`core/application/batch_review.py`; the comparison and the flag states are pure functions in
`core/batches/reviewing.py`, tested without a workspace.

```
BatchReview
  id, label, listing_template
  drafting: int
  setup: {garment, description, pricing: {name, about, file, facts}}
  listings: [ReviewListing]

ReviewListing
  row                      the row's id, used in every address and write
  name, title, lead, tags
  reviewed, deployable     as on BatchRowDetail
  on_etsy: bool            the lockfile has an Etsy listing id
  blocked: [{part, where, message}]   part is title, lead or other
  setup: [{part, name, about, file, facts, state, offer_batch}]
                           facts is [{label, value}], made by `core/application/setup_choices.py`
  flags: [{image, changed}]
  images: [ReviewImage]
  picture_versions         as on ListingDetail, so `galleryPicture` in media.ts takes it

ReviewImage
  id                       entry id, or file ref
  entry                    the MediaEntry
  kind                     photo | video | colour | shared
  label, colour
  editable: bool           a mockup or canvas
  print: {x, y, width} | null   per cent of the photo
```

Names come ready to show: *Standard tee* for `pricing-plans/standard-tee.yaml`, *Size guide* for
`common-media/size-guide.png`, *Blue jean* for `blue-jean`, and *$24.99 to $30.99* for prices. A garment
that goes by its profile's own name keeps it as it is.

`images` is in gallery order, and the first one that isn't a video is the listing's first image,
whatever its kind.

**Kinds**. The same rules for every listing, read from the listing's own gallery:

1. `shared`: a file, image or video, whose ref is in the frozen template's `media`. The template's own
   files are copied into each listing under the same ref, so comparing refs is enough.
2. `colour`: a mockup of the template named by the listing's `etsy.variation_images`. Without one, a mockup of the
   colour-matrix template with the most entries in the listing, if it has at least three.
3. `video`: any other video.
4. `photo`: the rest.

**Print** is the centre and width of the artwork's box: `scene_boxes(template, layer_boxes(positions,
template))` over the photo's size (`scene_size`, `core/layers/context.py`). For a turned box they are of
the upright rectangle around it. It is null for files,
canvases, templates with more than one box, and a photo whose size can't be read. Photo sizes are read
once per template and colour in a request.

**Reading many listings.** One `WorkspaceFacts.gather` serves the whole request, as `_batch_detail`
does, and `read_listing` in `core/application/listing_reads.py` takes it. The versions of a mockup
template's files are read once for all the listings that use it. Etsy's states are the ones the app
already knows (`remembered_states` in `server/api/etsystate.py`); `stale_ok=True` still asks Etsy for a
listing it has never asked about, and the review never does. A listing whose file can't be read is in
the answer with its error in `blocked`, its words as the file has them, and no setup and no images. The
rest still load. A title over Etsy's 140 characters makes the file unreadable, so that error's `part` is
`title`.

**Order** is the batch's rows. A row is in the answer when `reviewable(row)`. `drafting` counts rows
whose AI work is queued or running and rows not created yet.

The other addresses are writes, and each answers with the listing's new `ReviewListing`:

| Address | Body |
|---|---|
| `PUT /api/batches/{batch_id}/rows/{row}/flags` | `{image, flagged}` |
| `PUT /api/batches/{batch_id}/rows/{row}/setup` | `{part, choice: batch, listing or ask}` |
| `PUT /api/batches/{batch_id}/rows/{row}/words` | `{title?, lead?, tags?}` |

`PUT …/rows/{row}/reviewed` stays as it is and answers `BatchDetail`. The page takes `reviewed` and
`deployable` for its row from it. Deploy reviewed (scope `batch`, ADR-0059) is unchanged too.

`words` exists because the review doesn't hold a whole `ListingDetail`, which the editor's
autosave needs, and because a lead must be written together with the description body it sits in. It
reads and writes the document under one lock, through `change_listing`, and what it leaves out stays. It
checks the document it is about to write and not the one it read, so a title over 140 characters in the
file can be mended here. Until it is, a new lead or new tags are refused unless they come with it.

A write answers a refusal with the status and `detail` every route uses: 404 for a batch, row or image
that isn't there, 409 for a row that can't be reviewed, a shared image or a batch's choice that isn't
offered. When the listing can't be written, or can't be read, it is a 422 that also has the `field_errors`
the editor gets (`SaveRefusal`), a title, a tag or their number under `etsy`.

## Pictures ready before they are asked for

`SceneWarmer` draws a listing's full-size scenes when the machine is idle, but only listings edited in
the app ask for it. Two more places do:

- the routes that confirm a batch and retry a row (`confirm_staging`, `retry_batch_row`), for the
  listings they made, so a batch's pictures are drawn while the seller does something else;
- `GET …/review`, for every listing in it, the ones that aren't approved first and all ahead of other listings.

The page reads its answer again on focus, and every five seconds while the batch drafts, so the review
asks through `SceneWarmer.request_ahead`, with a digest of each listing's `scene` versions. The warmer
draws each scene once for one digest. A scene that failed, or that a cut-short pass didn't reach, is
tried again on the next read. The listing being drawn starts over only when its digest changes. What
was drawn is kept in memory, so after a restart the first read looks every scene up once more.

The scene cache holds 3 GiB, about 600 full-size scenes (`SCENE_CACHE_BYTES`,
`core/preparation/scene_cache.py`). A full batch is up to 500. With the 2 GiB it had before, about 400,
the last listings of a full batch pushed out the first.

The page then keeps ahead of the seller, once the listing on screen has its own pictures:

| Pictures | How | Size |
|---|---|---|
| The first image of the next listing that waits, of the two after this one, and of the one before | `useHeldPictures` | editor, 900 px |
| The walls of the next one that waits, the one after this and the one before | `useHeldPictures` | tile, 360 px |
| A still of their clips | `useHeldStills`, drawn on a canvas | 480 px |
| The other images of the listing on screen, for a press on the wall | `useHeldPictures`, as they came and not decoded | editor |

A still counts as drawn once a frame is on its canvas, which one pixel that isn't clear says. WebKit can
say `seeked` some 25 ms before it has the frame, with `readyState` 4 and no event for when it does. That was
12 of 1,470 clips on a loaded Mac, and all of them drew on a later try. So the page looks for it every 25 ms
for two seconds. A clip that never gets to its place is given up after ten seconds. Where no still comes, the
tile has the clip itself, paused half a second in, over a play sign (`parts/RestingClip.tsx`), and counts as
loaded. Only one clip on the page does this at a time, since it keeps its connection. Other places have the
sign. If that clip fails too, the tile says *Didn't load*.

`useHeldPictures` stops at eight, counted for 900 px pictures, and loads two at a time. The review
passes other numbers for the walls: 44 at most, and four at a time, since three walls take longer than
three seconds on a slow link two by two. A tile decodes to about 0.5 MB, so three walls and four editor
pictures are about 35 MB. Most often the next one that waits is the one after this, and it is two walls
and three editor pictures, about 25 MB, as much as eight editor pictures. On a phone only the next
listing that waits is held. It answers whether all it was given have come, and the listing's own other images load
only then: the next listing is worth more to the seller than a larger tile. They are held too, because the
browser's cache alone asks the server about each one again, which is 200 ms on the slow link. Not decoded,
since up to twenty of them would take 65 MB, and one takes a few milliseconds when it is pressed. Until a
large picture is there, the one on the wall stands in its place, scaled.

They come in that order: the first images, and only then the walls and the clips. A `video` element keeps
its connection open for as long as it exists, and a browser gives a page six, so a few held clips stop
every picture behind them. A clip is therefore let go as soon as its frame is drawn, and the wall shows
the drawing.

An image drawn more than 1.3 times its own pixels, those of a sharp screen counted, changes to the next
size once that has loaded: a zoomed tile to `editor`, a zoomed first image and the large view to `full`. The
picture on screen stays until then, so nothing goes blank. The first image isn't changed before it is zoomed,
also where a sharp screen draws it a little over that, because every listing would then cost a full picture.
Larger ones load off the page (`useSharper.ts`), so neither the main button nor what is held ahead waits for
them, and the wall asks for its own only once the listings beside this one are ready. They are asked for after
150 ms, so holding an arrow in the large view asks for none on the way.

Where a zoomed print goes is worked out in `printZoom.ts` from `print` and the photo's shape, which the
picture itself gives once it has loaded.

The first image is checked for a scene drawn from stale pixels, as the Images tab's preview is, but not
through `useCheckedPicture`: that asks the server about each new address, and going to the next listing
must ask for nothing. The check is a cached query instead (`sceneCheck.ts`), asked ahead for the listings
whose first image is held, and the picture is held at the address the check answers with, which is the
one the page then shows. `usePicture` follows one picture's loading, failing, *Retry* and missing layers.

## The page

### Addresses

| Address | Shows |
|---|---|
| `/batches/:id/review` | replaces itself with the first waiting listing, or the last screen |
| `/batches/:id/review/:row` | one listing. `?image=<id>` has that image at the left, `?write=title` or `?write=lead` the cursor in that field. `?flagged=1`, which the batch page's chip has, replaces itself with the flagged image's |
| `/batches/:id/review/end` | the last screen |

A row's id is 16 hex characters, so `end` can't be one. Going from listing to listing replaces the
history entry, so Back leaves the review. The page stays mounted across the three. `/batches/:id/review`
is one entry in `DEFERRED_PAGES`, with a guard in `everyPageLoads.test.ts` for `src/pages/review/`.
The batch page loads that code when the pointer reaches *Review* or, on a phone, when the page is quiet.

`AppShell` gets a third look beside `shell` and `shell--detail`: `shell--whole`, with no sidebar, tab
bar or search shortcut. The simulator's banner stays, small and in the left margin, and so does the
backup warning's.

A page with code of its own used to split what every page loads into more files, one for each set of
pages that share a module, at a cost of about 300 bytes each. `everyPageFiles.ts` keeps them to one file,
and one more for what the buyer simulator's pages share.

### Files

| File, in `pages/review/` | Holds |
|---|---|
| `ReviewPage.tsx` | the read, the address, which layout |
| `useReview.ts` | what the seller can do: approve, flag, answer, write, go. Sends the writes and shows them at once |
| `reviewRules.ts` | pure: waiting, set aside and skipped, next, the main button's case, the counts, the last screen's cards, the sentences |
| `useWall.ts` | the layout's sizes, for the whole batch at once |
| `useAhead.ts`, `sceneCheck.ts`, `heldStills.ts` | the pictures and the clips' stills kept ready |
| `useSend.ts` | *Send*: the deploy it starts, the one in its place, and what Enter says |
| `useEnd.ts`, `useSettled.ts` | the last screen: held back and approved, the focus after a card goes, and presses that came too soon |
| `refusalSays.ts` | what a press the server didn't take left as it was |
| `useWords.ts` | the title and the lead while they are written, and going on once they are saved |
| `useZoom.ts`, `useSharper.ts`, `printZoom.ts` | prints close up, and larger pictures for them |
| `useCover.ts` | the focus and Esc of what is open over the page |
| `useDecision.ts`, `noteOf.ts` | the main button with its press, and what stands beside it, for both layouts |
| `phone/useWalk.ts`, `phone/walk.ts`, `seenImages.ts` | what was seen on a phone, and what its button brings up next |
| `useLook.ts` | the image at the left, and its place in the address |
| `useKeys.ts` | the keys, given as a map from key to what it does |
| `laptop/`, `phone/` | the two layouts |
| `parts/` | image, tile, words, tags, a part of the setup and what it is, question, note, large view, cards |

`reviewRules.ts` answers the table in the spec's *The main button* as one function that returns which
row applies. Both layouts, the keys and the last screen use it, and its tests are the table.

### State

- The server's answer, under one query key, is the only copy of the batch. `api/batches.ts` gets
  `reviewQuery(id)` beside `batchQuery`.
- **Writes show at once.** Approve and Flag change the page before the server answers. Follow
  `useReceiptAction`'s `optimistic`: the page is shown through the waiting change and the cache isn't
  written until the answer comes, so a refused press leaves nothing to put back.
- Writes for one listing go in order. Writes for different listings don't wait for each other.
- After a write the batch page's query is marked stale.
- **Words** are saved when Enter is pressed or the field is left. `useWords` holds what is typed, above both
  layouts, and `leave` is the one way to another listing: it saves, waits for the answer, does what the
  press was for (an approval) and goes. A refusal puts the words back in the field and cancels that.
  While words are unsaved, closing the tab and leaving the review ask first (`useUnsavedWarning`).
- A write can wait seconds for a connection behind slow pictures. All of them are sent with `keepalive`
  (`api/batchReview.ts`), so the browser still sends one whose page is closed, reloaded or dropped by a
  phone. A second press on the same listing waits for the first one's answer, and isn't out yet then.
- The fields are always there, over the words and see-through until pressed, so the browser itself puts
  the cursor where the press was.
- `meta.refresh: "page"` reads it again when the window comes back. While `drafting` is over zero it is
  also read every five seconds, as the batch page does. A read never replaces a word being typed.
- What only this visit knows: the image at the left, zoom, what was seen on a phone, a flag just
  taken off, the last approval for *Undo*, and the listings skipped.
- **Skipped** listings are held by row with what was wrong with their words at that moment. One counts as
  skipped only while the same is wrong, so writing the title ends it without anything to clear, and a
  lead that is missing too is then asked for. `useReview.ts` keeps them outside the page, since *Edit*
  leads out of the review and back, and empties them when the review is opened without a listing in the
  address, on another batch, or by a reload.
- Who waits is decided in `reviewRules.ts` alone (`firstWaiting`, `nextWaiting`). Where the review opens,
  *Next*, *Finish* and the pictures loaded ahead ask it. The server has no such rule: it draws the
  pictures of every listing that isn't approved first, and lists what blocks each.

**What counts as seen on a phone.** `seenImages.ts` holds what was seen in the batch under review, by the
address of the image's tile picture, and `useWalk` adds to it. Three quarters of the image have to be on the
screen and the picture there, at the same moment. What follows from that:

| Case | Seen |
|---|---|
| Three quarters of it come by, however fast | yes, if the picture was there |
| It loads after it has left the screen | no, it has to come back |
| It loads while it is on the screen | from then on |
| It loads, or is uncovered, in the frame it leaves the screen | no. `useWalk` has the observer look at it again before it counts, since the last record may be a frame old |
| It is higher than the window | once it fills three quarters of the window |
| It failed | never. Once it was on the screen the button no longer goes to it, and says *Next*, not *Approve*. After *Retry* it has to come by again |
| A clip | by its still, or by the clip itself where the browser gives no still |
| It is open large, by a press, a swipe or the row | yes, once its tile picture is there |
| It is on the page under a sheet or a large image | no |
| Behind the button | can't happen: the foot is not over the images |
| The listing is opened again | still, from before |
| The picture was changed | no: it has another address |
| The review was left, to the editor or the batch page | still, until another batch's review opens or the page reloads |

The title and the lead come before that, on a listing with one image too. They count as read once their end has
been on the screen, or while they are typed there, and are held in `seenImages.ts` by what they say. So
*Undo* doesn't ask for them again, and other words do.

An approved listing doesn't ask, and neither does one that can't be approved for another reason, except a
flagged one.

A card on the last screen shows an image or two of its listing. Until the others were seen it has *See all
images*, which opens the listing, where it would have *Approve*. An image that is only looked at large from
the last screen doesn't count.

**What covers the page** (the whole batch, the large view, the tags) is one state in the layout, for the listing it was
opened on, so another listing uncovers the page. The page gives up its keys meanwhile and the main button
waits 450 ms again after it. The large view (`parts/LargeView.tsx`) has keys of its own and is given its
listing and image, so the last screen can open it too. A video plays there and is a still at the left
meanwhile: only one exists at a time.

### Layout

`useWall` is given every listing in the batch and the room there is, and returns one set of sizes: how
many photos go across, with twice as many colours, and how the width divides between the wall and the
first image. It tries three to eight photos across, each at every width of the wall whose rows fit the
height, and scores them. The score adds the logarithms of the first image's width and a photo's, so
neither takes all the room, and takes off for empty margins and empty places in the last row. The
longest title and lead in the batch decide how much height the words get. Sizes change with the window or when listings join, and not while words are being edited.

It is a pure function of the listings' counts and text lengths and the window, inside a hook that
measures. Its unit tests are the five window sizes with the fullest listing and the longest words.

The laptop layout is for `(min-width: 940px)` without a phone held sideways, and everything else gets
the phone layout. That is wider than `PHONE_QUERY`, which the rest of the app uses, so the review has a
query of its own next to it in `phone/usePhone.ts`, `REVIEW_PHONE_QUERY`. The app's phone parts ask
`useIsPhone`, which is also true inside `PhoneLayout`, so they work in the review's wider windows too.

**Back on a phone** closes what is open, one thing at a time, and then leaves the review for the batch page:
the batch sheet, the tags sheet and the large image, on a listing and on the last screen. Each has an entry
in the browser's history (`sheetHistory.ts`), so the phone's edge swipe and Android's button do the same.
A field with the cursor in it has none: the phone's own Back closes the keyboard, and the next one saves the
words or asks. Going to a listing replaces the address, and so does *Edit*, which writes the image into it
first. Out of a sheet or a large image either would replace the sheet's entry instead of the page's, so they
wait until that is gone (`onPageEntry`). After the editor's way back, Back leaves for the batch page: on a
phone that way is a step back when the review went to the editor itself, which its history entry says
(`OVER_REVIEW` in `editor/wayBack.ts`).

### Existing parts it uses

`useModal` for the large view and the whole batch, `PhoneSheet` for the phone's sheets, `sheetHistory.ts` so Back closes
them, `Chip`, `Tip`, `ErrorText`,
`LoadingLine`, `MutedClip`, `BatchRunStatus`, `startRun`. Look in `components/ui/` before making a part.

## Edit, and back

The editor learns a second place to go back to. `?review=<batch>/<row>` is read where `?batch=` is
(`ListingEditorPage.tsx`), and wins over it. `&image=<id>` is the image to come back to, and `&end=1`
means the last screen. The crumb reads *Back to review*. `pages/editor/wayBack.ts` reads all of them.

| From | Goes to |
|---|---|
| *Edit*, laptop | `/listings/:name/images?review=…&image=<id>`: the Images tab with that image shown |
| *Edit*, phone | `/listings/:name/images/:entryId?review=…&image=<id>`: the image's page, whose back goes to the review |
| *Full editor* | `/listings/:name?review=…&image=<id>` |

The Images tab remembers the image it shows by `useViewState(scope, "focus")`; `?image=` sets it when
the page opens, once for a visit, so a reload keeps what the seller pointed at since. Every place that
rebuilds an address inside the editor keeps these parameters and `batch` (`keptSearch`): the image
editor's open, switch and close in `useImageEditorRoute.tsx`, the image pages in
`phone/phoneAddress.ts`, a rename in `ListingEditorPage.tsx`, and the way through the graphic
component editor and back (`ImageEditorDialog.tsx`, `ComponentEditorDialog.tsx`).

In the same moment the page scrolls to the preview (`arriveAt`), whose stage has its size before the
picture comes, so nothing moves afterwards. It writes that place where `useViewScroll` looks for the
one to return to, which keeps the two from scrolling against each other. `PreviewPane`'s `wayBack` is
the second *Back to review*, there when the address has both `?review=` and `?image=`.

Every way to the review saves first and stays when that fails, the browser's Back too
(`ReviewLeaving.tsx`). *Back to batch* saves in its press only, as before. A router asks one blocker, so
while the image editor or a phone's Layers card holds the ways out, it asks for the page as well
(`hooks/leavingPage.ts`).

The way back is `/batches/:id/review/:row?image=<id>`, or `/batches/:id/review/end`. *Edit* first puts
the image in the review's own address, so the browser's Back finds it as well. The review reads its
answer again when it mounts, and until that comes it shows the one it had. So the editor, once
saved, writes the listing's words and picture versions into that answer: a new title is there at once and
isn't asked for any more, and a changed picture has a new address and shows as loading.

## The batch page

`BatchSummaryPage.tsx` and `batches/BatchGlass.tsx` get the *Review* button (`batches/ReviewLink.tsx`) and the
*Flagged* chip. The number is the reviewable rows that aren't reviewed, which the page already has.
`BatchDeployButton` takes whether it is the filled one.

## Sending

*Send* starts the run `BatchDeployButton` starts (`kind: "plan"`, `scope: "batch"`, `publish: false`)
and opens `runReviewUrl(id)`. The part that starts it (`batchDeploy/startBatchDeploy.ts`) and the one that
finds the batch's running deploy (`useBatchRun.ts`) moved out of that component, so both use them. The
count is the rows with `deployable`, which is what the run will take. An approval shows at once, so a
listing Etsy doesn't have counts before the server has said so. *Send* waits for every answer before it
starts, and doesn't start when one was a refusal.

## Measuring

`tests/browser/test_speed.py` gets rows R1 to R4 and R6 to R8, R1 and R3 on a phone too, with their limits, and R5 as a timed
request. They use a batch from a new `tests/support/batch_review.py`: ten listings like the mockup's,
one with another price, and a variant with 25 listings of 20 images for R5. Each PR adds the rows it
owns.

`telemetry/waits.ts` gets `next listing`, from the press to the next first image painted.
`docs/guides/performance-timings.md` lists it.

Ordinary tests hold what makes the numbers true, so they can't be flaky: no request when going to a
listing whose neighbour was on screen, no scene composed by a preview after the warmer ran, one
`WorkspaceFacts.gather` for a batch of 25, and an approval on screen while its answer is held back.

## Tests

| Layer | Where | Holds |
|---|---|---|
| Pure | `tests/core/unit/`, `pages/review/*.test.ts` | flag states, setup comparison, kinds, `reviewRules`, `useWall`'s sizes |
| Store | `tests/core/unit/test_batch_store.py` | the table in *What a batch row remembers*, and old rows without the new fields |
| Server | `tests/server/behaviour/test_batch_review_answer.py`, `test_batch_scene_warming_api.py` | each address: answers, refusals, what reached `listing.yaml`; pictures drawn ahead |
| Page | Vitest beside the page | writes that wait, fail or arrive late, focus, names |
| Browser | `tests/browser/test_batch_review_*.py` | the way through a batch on a laptop and on a phone, sizes, keys, editing and coming back, by keyboard alone, and by the accessibility tree |

The deploy engine isn't touched. `tests/core/behaviour/test_deploy_marks_reviewed.py` gets the case of
a flagged listing.
