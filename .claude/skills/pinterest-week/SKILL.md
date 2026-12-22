---
name: pinterest-week
description: Pick, word and board next week's Pinterest pins in the pin week's one T3 thread. Each turn the app sends (build, remake, post, verify, readback) names its week and ends with an `etsy-listings pinterest` command. Use when a brief names this skill or a pin week (its Monday's date, `2026-12-28`).
---

# Pinterest week

A pin week is the pins for one Monday–Sunday. It has one T3 thread, and each message the app sends into it is one **turn**: the brief names the turn, the week and the run folder. Your work reaches the app only through `etsy-listings pinterest …`. The app owns the rules, the records and the images: it renders every pin you add and checks every field, and the seller approves each pin before anything posts. You choose: which listings, which image, the words and the board.

## Start

1. Read the brief: `Turn`, `Week`, `Run folder`, and the lines after it that say how to run `etsy-listings` (`uv run --project "REPO" etsy-listings …`) and which `--server` to give each `etsy-listings pinterest` command. Without those lines, use the ones from the thread's latest brief, or `etsy-listings` as it is.
2. Read the run folder's files, again at the start of every turn:
   - `shortlist.json`: the listings this week may use, each with `listing_name`, `etsy_id`, `title`, `tags`, `section`, `reasons` (`seasonal` occasions with `days_until`, `created_at` when new, `units_sold`), `taken_as` (the reason whose quota took it), `mockups` (gallery images you pass as `--mockup`), `design` (its print file), `variants` (its unused SEO wording, each with an `id`) and `needs_variants` (true when it has none left);
   - `mix.json`: the week's `slots` (number and time, US Eastern), how many are `app_made`, `scenes` (AI scenes) and `videos`, and `scenes_left`, the month's AI scenes left;
   - `boards.json`: the account's boards.

Done when you know the turn, the week, the slots and the shortlist.

## Turn: build

Fill every slot, then end the turn.

1. **Plan the week.** Give each slot one listing, by `taken_as` in roughly the shares the shortlist was cut to (its `quotas`). Seasonal listings go closest to their occasion's day: the smallest `days_until` goes earliest. Keep neighbours varied: no two pins of the same occasion or the same style back to back, and each listing once.
2. **Choose the image.** Make `scenes` of the slots AI scenes, `videos` of them slideshows and the rest app-made, as `mix.json` says. When `scenes` is 0 the month's AI scenes are used up: every slot is app-made, and the app refuses an AI pattern.
   - `mockup`: one of the listing's `mockups`, the one where the print is largest and clearest. The app makes it a square pin, centred on the print.
   - `artwork`: the print alone on a flat colour, for a design that reads well without a shirt; give `--colour #rrggbb`, usually the shirt colour of its first mockup.
   - `model`: a person wearing the shirt in a setting, for a design with a clear audience (a hiker, a teacher, a dad at a barbecue).
   - `flatlay`: the shirt laid flat with one prop that names the occasion or hobby. Make both in Kittl (*Making an AI scene*), and give the best-selling or most seasonal listings the AI slots.
   - `video`: a slideshow the app makes from up to 6 of the listing's mockup photos (its `mockups` without size guides or info cards), for a listing with at least 4 whose photos differ (models, colours, settings). Pass `--mockup` for the photo it opens on, which is also its cover; the rest follow in the gallery's order. The app refuses a listing with fewer than 4.
3. **Word the pin from a variant.** Give the pin one of the listing's `variants`: its `id` as `--variant`, its `title` and `description` word for word. Pick the variant whose phrase fits the pin's occasion and image best. When the listing has `needs_variants: true`, run the `pinterest-seo` skill for it first and use one of the variants its `seo set` answer prints. The app refuses a variant already used on an earlier pin, and marks the one you give used when the pin is uploaded.
4. **Pick the board.** Prefer a board in `boards.json` whose name fits the pin's occasion, section or theme. Propose a new board only when several shortlisted listings share a theme no board covers, named the way people search ("Valentines Day Shirts"), and pass `--new-board` with it. Pass `--new-board` on every pin you put on a board that isn't in `boards.json`, and never on one that is.
5. **Add the pin**, one command a slot:

   ```sh
   etsy-listings pinterest pin add --week 2026-12-28 --slot 1 --listing take-a-hike --pattern mockup --mockup .cache/renders/take-a-hike/flat-lay-01/moss.png --title "Hiking Shirt for National Park Lovers" --description "A retro hiking shirt for national park trips." --variant 3f2a9c1b --board "Hiking Shirts"
   ```

   It prints `{ok, pin, errors, render_errors}`. With `ok: false` nothing was added: `errors` lists every field's refusal at once, so fix them all and run it again.
6. **Check the renders.** `render_errors` on any answer names each of the week's pins whose image failed and why (a crop that cuts the print, for example). Replace each with another mockup or `artwork` (*Replacing a pin*).

Done when every slot has a pin, or the shortlist has nothing left that fits one, and no `render_errors` remain. Then end the turn with `week ready` (*Ending a turn*). The seller fills an empty slot in review, so an empty slot is better than a weak pin.

## Turn: remake

The seller asked for a new AI scene for one pin. The brief names the `Pin`, its `Listing`, the `Pattern` (`model` or `flatlay`), the `Print` file Kittl takes as its reference, the seller's `Prompt` as Setting, Person, Props and Mood lines, and the pin's title, description and board.

1. **Make the scene** in Kittl from the seller's prompt (*Making an AI scene*). Keep every line the seller wrote; fill a missing one from the listing. With no prompt at all, write one as for a build.
2. **Replace the pin** with the scene, the prompt you used, and the brief's title, description and board. Keep the words: they are the pin's SEO variant, or the seller's own. Add `--new-board` when the brief's command has it.

   ```sh
   etsy-listings pinterest pin replace 2026-12-28-1 --pattern model --image scene.png --prompt "Setting: a pine forest trail at golden hour
   Person: a hiker in her 30s, laughing
   Props: a trail map
   Mood: warm and candid" --title "Hiking Shirt for National Park Lovers" --description "A retro hiking shirt for national park trips." --board "Hiking Shirts"
   ```

   The pin keeps its slot and goes back to the seller for review. The scene uses one of the month's AI scenes.
3. **When Kittl fails the check twice**, or Kittl can't be reached, end the turn with `turn failed` for that pin. The pin keeps its old image:

   ```sh
   etsy-listings pinterest turn failed --week 2026-12-28 --pin 2026-12-28-1 --reason "Kittl warped the print on both tries"
   ```

Done when `pin replace` answered `ok: true`, or `turn failed --pin` did. The remake turn ends there: there is no `week ready`.

## Making an AI scene

Each scene costs one of the shop's monthly AI scenes and about 20 Kittl tokens, so make each one count.

1. **Write the prompt** as four labelled lines, which is also what you pass as `--prompt`: `Setting:` (the place and light), `Person:` (a model shot only: who wears the shirt and what they're doing), `Props:` (a flat lay's one prop, or what the person holds) and `Mood:`. Add to it for Kittl: "A photo of a person wearing the t-shirt in the reference image" (or "the t-shirt in the reference image laid flat on a surface"), "with the reference design printed on the chest exactly as it is, the same colours, undistorted", and "no text, no logos, no watermarks besides the print".
2. **Generate** with the Kittl MCP: `kittl-get-ai-generation-guidance` first, then upload the brief's `Print` file through `kittl-upload-image` and call `kittl-generate-media` with the **Nano Banana 3 2K** model (id `cmxera3wh0plk0hcmm81hymap`, 20 tokens, 1664 × 2496 at 2:3) and aspect ratio **2:3**, the upload as the reference image. Not Nano Banana 2.1: it is a 1K model, below the 1000 × 1500 pin size. Download the result to a file in the run folder.
3. **Check it** by looking at it before you submit:
   - the print matches the listing's: the same design, colours and words, legible, not warped or cropped;
   - one shirt, worn or laid flat as the pattern says;
   - no extra text, logos or watermarks;
   - no warped hands, faces or shirt seams.

   If it fails, generate once more with the problem named in the prompt ("the print must be flat and undistorted"). A second failure ends the remake with `turn failed --pin`, or in a build, an app-made pattern for that slot.
4. **Submit** with `--image FILE --prompt "..."`. The app refuses a scene that isn't 2:3 (within 1%) or is under 1000 px wide, and a scene once the month's scenes are used up.

## Turn: post

Put the approved pins on Pinterest's schedule with a bulk CSV. The seller approved every pin in it; the app wrote the CSV and decided when each posts. Pinterest fetches each pin's image from the shop's public GitHub Pages site, so the images go there first.

1. **Read the upload.** The brief names `upload-N.csv` and its media list `upload-N.json` in the run folder: `pins` (their ids), `csv`, `pages_repo`, `pages_url`, `pages_clone` (the local clone of the Pages repo) and `media` (each file's `from` on this PC, `to` in the clone, and the `url` Pinterest will fetch).
2. **Find the clone.** When `pages_clone` is null, end the turn with `turn failed` and the reason "Pinterest posting needs the Pages site's folder on this PC: set posting.pages_clone in pinterest.yaml". Otherwise bring it up to date with `git -C "CLONE" pull --ff-only`.
3. **Publish the images.** Copy each `from` to `CLONE/to`, creating `media/WEEK/`. Delete each `media/<week>/` folder whose week (its folder name, a Monday) is more than 4 weeks before this turn's week: Pinterest keeps its own copy once a pin is made. Then commit and push with this shell's own git credentials:

   ```text
   git -C "CLONE" add -A media
   git -C "CLONE" commit -m "Pins for the week of WEEK"
   git -C "CLONE" push
   ```

   A push that is refused ends the turn with `turn failed`, saying what git said.
4. **Wait for the site.** GitHub Pages serves new files about 2 minutes after a push. Run `wait_for_pages.py`, next to this skill, on the upload's media list: `python "REPO/.claude/skills/pinterest-week/wait_for_pages.py" "RUN/upload-N.json"`. It reads each `url` from the file itself and checks them every 30 seconds for up to 10 minutes, then exits 0 when all answer 200. Don't write your own loop: a URL piped out of Python on Windows keeps its `\r`, and curl then fails it with code `000`. When it exits 1, end the turn with `turn failed`, naming the URL it prints.
5. **Upload the CSV in Chrome.** Open `https://www.pinterest.com/settings/bulk-create-pins` with Claude in Chrome, choose the CSV file from `csv`, and upload it. Pinterest answers "Upload successful" and says processing takes about 2 hours. When Chrome isn't signed in to Pinterest, end the turn with `turn failed` and the reason "Chrome isn't signed in to Pinterest". Don't sign in or type a password yourself.
6. **Say what went up.** End the turn with `week uploaded`, listing the pins in the CSV you uploaded (all of `pins`, unless Pinterest refused some rows at upload: leave those out, and the app tries them again):

   ```sh
   etsy-listings pinterest week uploaded --week 2026-12-28 --pins 2026-12-28-1,2026-12-28-2
   ```

Done when Pinterest accepted the CSV and `week uploaded` answered `ok: true`. The app sends the first verify turn within a minute or so, then more with longer waits while pins are still missing.

## Turn: verify

Check that Pinterest scheduled every pin of the last upload.

1. **Read the check.** The brief names `verify-N.json` in the run folder: each uploaded pin's `id`, `title`, `board`, `new_board` (the CSV was to create the board) and `publish_date` (in the Pinterest account's time zone).
2. **Look in Chrome.** Open the profile's **Created** tab (`https://www.pinterest.com/<account>/_created/`; Pinterest may move it to a locale host such as `no.pinterest.com`) and its "Scheduled Pins" row. `/_scheduled/` redirects to the home feed. Match each pin of the check to a scheduled pin by title and board; the publish date settles a tie. A matched pin is `scheduled`; its Pinterest id is the number in its link (`/pin/1093453/`), when the list shows one. A pin with no match is `missing`: Pinterest may not have made it yet, and the app checks again later. A pin is `failed` only when Pinterest gives a reason it won't make it (on the page or in the upload's notifications); give that reason as `error`.
3. **Read the boards.** Open the profile's boards and note each board's name and link, so a board the CSV created is recorded.
4. **Write what you found** to the file the brief names, in this shape, one entry for every pin of the check:

   ```json
   {
     "pins": [
       {"id": "2026-12-28-1", "status": "scheduled", "pinterest_id": "1093453"},
       {"id": "2026-12-28-2", "status": "missing"},
       {"id": "2026-12-28-3", "status": "failed", "error": "Pinterest couldn't fetch the image"}
     ],
     "boards": [
       {"name": "New Years Eve Shirts", "url": "https://www.pinterest.com/naturallyinkedstudio/new-years-eve-shirts/"}
     ]
   }
   ```

5. **End the turn**:

   ```sh
   etsy-listings pinterest week verified --week 2026-12-28 --file verified-1.json
   ```

Done when `week verified` answered `ok: true`. A failed pin goes back to the seller as approved with your reason, and the next post turn tries it again while its time is far enough off. A missing pin stays uploading for the next check; the last check, about 3 h 40 min after the upload, fails any pin still missing.

## Turn: readback

Each Monday morning the app asks what Pinterest shows for the last 4 weeks of pins. It matches what you find to its own pins by title, board and date, so copy those as Pinterest shows them; don't look up the app's ids.

1. **Read the list.** The brief names `readback-<monday>.json` in the run folder: the app's pins of the last 4 weeks, each with `title`, `board` and `date` (the publish date in the Pinterest account's time zone).
2. **Read the boards.** Open the profile's boards in Chrome and note every board's name, link and pin count.
3. **Read the stats.** Open Pinterest Analytics, set the range to the last 4 weeks (ending yesterday, Sunday) and the content type to all pins, and read each pin's impressions, saves and outbound clicks. Open each pin of the list on its board to copy its link (`https://www.pinterest.com/pin/1093453/`).
4. **Write what you found** to the file the brief names, one entry for each pin you found, in this shape:

   ```json
   {
     "pins": [
       {"title": "Retro Hiking Shirt for National Park Lovers", "board": "Hiking Shirts", "date": "2026-12-21", "url": "https://www.pinterest.com/pin/1093453/", "impressions": 412, "saves": 9, "outbound_clicks": 6}
     ],
     "boards": [
       {"name": "Hiking Shirts", "url": "https://www.pinterest.com/naturallyinkedstudio/hiking-shirts/", "pin_count": 12}
     ],
     "range_end": "2026-12-27"
   }
   ```

   Leave out a pin you couldn't find; give `boards` only when you read the profile's boards, as they replace the ones the app knows.
5. **End the turn**:

   ```sh
   etsy-listings pinterest week readback --week 2026-12-28 --file readback-2026-12-28-found.json
   ```

Done when `week readback` answered `ok: true`. Its `not_found` lists the app's pins you didn't report and `unmatched` the titles it couldn't place; their links and stats wait for next Monday's read-back, as the app takes one `week readback` a Monday.

## Replacing a pin

```sh
etsy-listings pinterest pin replace 2026-12-28-1 --pattern artwork --colour "#1d3b2a" --title "Retro Hiking Shirt for National Park Lovers" --description "A retro hiking shirt for national park trips." --board "Hiking Shirts"
```

The pin keeps its slot, gets the new image and words, and goes back to the seller for review. It takes the same fields as `pin add`, without `--week`, `--slot` and `--listing`.

## Ending a turn

End every turn with exactly one command: `week ready` for a build, `pin replace` for a remake, `week uploaded` for a post, `week verified` for a verify, `week readback` for a readback, or `turn failed` for any turn you can't finish (with `--pin` for a remake):

```sh
etsy-listings pinterest week ready --week 2026-12-28
```

```sh
etsy-listings pinterest turn failed --week 2026-12-28 --reason "The shortlist is empty"
```

`week ready` ends the build and tells the seller next week's pins are ready; `week uploaded` ends a post turn and `week verified` a verify turn (above). `turn failed` is for a turn you can't finish; the reason goes to the seller's phone and the Pinterest page word for word, so write it as one plain sentence to them. The app tries a failed post or verify turn again by itself later, or when the seller taps Try again. When the app's time limit (an hour by default) runs out first, it sends the week to review as it stands; a `week ready` after that is accepted and changes nothing.
