---
name: pinterest-week
description: Pick, word and board next week's Pinterest pins in the pin week's one T3 thread. Each turn the app sends (build, remake) names its week and ends with an `etsy-listings pinterest` command. Use when a brief names this skill or a pin week (its Monday's date, `2026-12-28`).
---

# Pinterest week

A pin week is the pins for one Monday–Sunday. It has one T3 thread, and each message the app sends into it is one **turn**: the brief names the turn, the week and the run folder. Your work reaches the app only through `etsy-listings pinterest …`. The app owns the rules, the records and the images: it renders every pin you add and checks every field, and the seller approves each pin before anything posts. You choose: which listings, which image, the words and the board.

## Start

1. Read the brief: `Turn`, `Week`, `Run folder`, and the lines after it that say how to run `etsy-listings` (`uv run --project "REPO" etsy-listings …`) and which `--server` to give each `etsy-listings pinterest` command. Without those lines, use the ones from the thread's latest brief, or `etsy-listings` as it is.
2. Read the run folder's files, again at the start of every turn:
   - `shortlist.json`: the listings this week may use, each with `listing_name`, `etsy_id`, `title`, `tags`, `section`, `reasons` (`seasonal` occasions with `days_until`, `created_at` when new, `units_sold`), `taken_as` (the reason whose quota took it), `mockups` (gallery images you pass as `--mockup`), `design` (its print file) and `variants` (stored wording, empty for now);
   - `mix.json`: the week's `slots` (number and time, US Eastern) and how many are `app_made`, `scenes` and `videos`;
   - `boards.json`: the account's boards.

Done when you know the turn, the week, the slots and the shortlist.

## Turn: build

Fill every slot, then end the turn.

1. **Plan the week.** Give each slot one listing, by `taken_as` in roughly the shares the shortlist was cut to (its `quotas`). Seasonal listings go closest to their occasion's day: the smallest `days_until` goes earliest. Keep neighbours varied: no two pins of the same occasion or the same style back to back, and each listing once.
2. **Choose the image.** Use app-made patterns only for now: `mix.json` gives every slot to them (AI scenes and slideshows arrive in later turns).
   - `mockup`: one of the listing's `mockups`, the one where the print is largest and clearest. The app crops it to 2:3 around the print.
   - `artwork`: the print alone on a flat colour, for a design that reads well without a shirt; give `--colour #rrggbb`, usually the shirt colour of its first mockup.
3. **Write the words.** Use one of the listing's `variants` with `--variant` when it has one. Otherwise write a title (up to 100 characters) and a description (up to 500) yourself, for Pinterest search: start the title with the phrase people type ("New Years Eve Shirt"), drawn from the listing's Etsy title and tags, then what makes it this design. The description leads with the same phrase, says who it's for and the occasion, in plain sentences. The app keeps your words as the pin's wording.
4. **Pick the board.** Prefer a board in `boards.json` whose name fits the pin's occasion, section or theme. Propose a new board only when several shortlisted listings share a theme no board covers, named the way people search ("Valentines Day Shirts"), and pass `--new-board` with it. Pass `--new-board` on every pin you put on a board that isn't in `boards.json`, and never on one that is.
5. **Add the pin**, one command a slot:

   ```sh
   etsy-listings pinterest pin add --week 2026-12-28 --slot 1 --listing take-a-hike --pattern mockup --mockup .cache/renders/take-a-hike/flat-lay-01/moss.png --title "Hiking Shirt for National Park Lovers" --description "A retro hiking shirt for national park trips." --board "Hiking Shirts"
   ```

   It prints `{ok, pin, errors, render_errors}`. With `ok: false` nothing was added: `errors` lists every field's refusal at once, so fix them all and run it again.
6. **Check the renders.** `render_errors` on any answer names each of the week's pins whose image failed and why (a crop that cuts the print, for example). Replace each with another mockup or `artwork` (*Replacing a pin*).

Done when every slot has a pin, or the shortlist has nothing left that fits one, and no `render_errors` remain. Then end the turn with `week ready` (*Ending a turn*). The seller fills an empty slot in review, so an empty slot is better than a weak pin.

## Turn: remake

Remakes arrive with AI scenes: until then the app sends no remake turn. If one comes, end it with `turn failed` and the reason "remakes aren't available yet".

## Replacing a pin

```sh
etsy-listings pinterest pin replace 2026-12-28-1 --pattern artwork --colour "#1d3b2a" --title "Retro Hiking Shirt for National Park Lovers" --description "A retro hiking shirt for national park trips." --board "Hiking Shirts"
```

The pin keeps its slot, gets the new image and words, and goes back to the seller for review. It takes the same fields as `pin add`, without `--week`, `--slot` and `--listing`.

## Ending a turn

End every turn with exactly one of these:

```sh
etsy-listings pinterest week ready --week 2026-12-28
```

```sh
etsy-listings pinterest turn failed --week 2026-12-28 --reason "The shortlist is empty"
```

`week ready` ends the build and tells the seller next week's pins are ready. `turn failed` is for a turn you can't finish; the reason goes to the seller's phone word for word, so write it as one plain sentence to them. When the app's time limit (an hour by default) runs out first, it sends the week to review as it stands; a `week ready` after that is accepted and changes nothing.
