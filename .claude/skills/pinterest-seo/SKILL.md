---
name: pinterest-seo
description: Write 3–5 Pinterest titles and descriptions for one Etsy listing, from its Etsy title and tags and Pinterest's own search suggestions, and store them with `etsy-listings pinterest seo set`. Use when a pin week's `shortlist.json` says a listing `needs_variants`, or the seller asks for new Pinterest wording for a listing.
---

# Pinterest SEO

The app keeps 3–5 **variants** per listing: a title and a description written for Pinterest search, the phrases pinners type rather than the shop's voice. Each pin of the listing uses one variant it hasn't used before, and a variant is used once its pin is uploaded. When none are left, you write a new set. `seo set` replaces all of the listing's variants, the used ones too.

## Steps

1. **Read the listing.** From `shortlist.json` take its `listing_name`, `title`, `tags` and `section`; outside a pin week, `etsy-listings pinterest seo show LISTING` prints its current variants, and its `listing.yaml` has the Etsy title and tags. Note who the design is for and the occasion: tag for the buyer the design names, not a pun's literal subject.
2. **Find the phrases.** Take the 3–4 main phrases from the Etsy title and tags ("new years eve shirt", "2027 party tee"). With Claude in Chrome, open `https://www.pinterest.com/`, type each phrase into the search box without pressing Enter, and note the suggestions it lists. Keep the suggestions that describe this design and its buyer; drop ones for other products or audiences. When Chrome isn't signed in to Pinterest, skip this and use the Etsy phrases alone. Don't sign in yourself.
3. **Write 3 to 5 variants**, each leading with a different kept phrase:
   - `title`: up to 100 characters. The phrase first, in title case, then what makes this design ("New Years Eve Shirt with Retro Disco Ball for a 2027 Party").
   - `description`: up to 500 characters. Opens with the same phrase, then who it's for and the occasion, in two or three plain sentences. Fold in one or two other kept phrases where they read naturally; no hashtags, no lists of keywords.
   - `keywords`: the 3–6 phrases the variant targets, lower case. They become the pin's Keywords in the bulk CSV.
4. **Store them.** Write the variants to a JSON file (in the pin week's run folder during a build, as `seo-LISTING.json`) and run:

   ```sh
   etsy-listings pinterest seo set take-a-hike --file seo-take-a-hike.json
   ```

   ```json
   {
     "variants": [
       {
         "title": "Hiking Shirt for National Park Lovers, Retro Mountain Tee",
         "description": "Hiking shirt for national park lovers: a retro mountain sunset on a soft tee. A gift for the hiker who plans every trip around a trail.",
         "keywords": ["hiking shirt", "national park shirt", "hiker gift"]
       },
       {
         "title": "National Park Shirt with a Retro Mountain Sunset",
         "description": "National park shirt with a retro mountain sunset, for road trips and trail days. Made for campers, hikers and anyone collecting park stamps.",
         "keywords": ["national park shirt", "camping shirt", "road trip tee"]
       },
       {
         "title": "Hiker Gift: Retro Mountain T-Shirt for Trail Days",
         "description": "Hiker gift idea: a retro mountain t-shirt for trail days and summit photos. A birthday or Christmas present for the outdoorsy friend.",
         "keywords": ["hiker gift", "outdoorsy gift", "mountain t-shirt"]
       }
     ]
   }
   ```

   It prints `{ok, listing, variants, errors}`. With `ok: false` nothing was stored: `errors` names every refused field at once (`variants[2].title` is the second variant's title), so fix them all and run it again. With `ok: true`, `variants` holds each new variant's `id`.

   When it exits 1 saying the listing's variants are still on pins not yet uploaded, nothing was stored: those pins would lose their wording. Don't retry. In a build, pin the listing with one of its unused `variants` if it has any, else leave it for another week; when the seller asked, tell them which pins hold the variants and that new ones can be set once those pins are uploaded or removed, or their day has passed.

Done when `seo set` answered `ok: true`. In a pin week's build, go back to the `pinterest-week` skill and pin the listing with one of the new variants: its `id` as `--variant`, its title and description word for word.
