# Pinterest pins: spikes

Status: in progress (started 2026-12-20).

These spikes test the assumptions behind the Pinterest pin automation design
agreed in a grilling session on 2026-12-20. Each spike records what was done,
the evidence, pass or fail, and the decision it settles.

## Design under test

- **Cadence:** 1 pin a day, configurable.
- **Selection:** listings whose holiday is 1–3 months away come first, then the newest listings and the best performers. Active stock and custom listings are eligible. A listing can be pinned again after 4+ weeks, each time with an image and wording Pinterest hasn't seen.
- **Weekly mix:** 4 app-made 2:3 image pins (mockup, headline, call to action, logo), 2 AI-scene image pins (Kittl first) and 1 slideshow video. Later the mix shifts toward whichever type gets the most total outbound clicks.
- **SEO:** a separate Pinterest SEO skill writes 3–5 title and description variants per listing. The weekly batch runs it on any listing that has no variants or has used them up.
- **Boards:** one per Etsy shop section, each with an optional search-friendly name. The AI maps each section to a holiday, and the seller can correct it.
- **Weekly flow:** an agent prepares the batch on Saturday. A push notification goes out and the seller reviews it on an app page. Nothing posts unapproved, which Pinterest's developer guidelines require. Pins go out at 8pm US Eastern. The batch day and posting time are configurable.
- **Links:** Etsy share links, for the Share & Save fee refund.
- **Posting:** through the API once Standard access is granted. Until then, media goes to a public GitHub Pages repo and Claude in Chrome uploads a bulk CSV.

## Ground rules

- **Spikes are throwaway.** No app code goes on main; use the scratchpad or a `spike/pinterest-*` branch.
- **Reads against the live shop are fine.** Anything public (posting pins) or that creates an account needs the seller's go-ahead first.
- **Guard against hitting the real shop by accident:** run anything that could with `env -u ETSY_LISTINGS_ROOT`.

## Questions for the seller

| # | Question | Asked | Answer |
|---|---|---|---|
| Q1 | Seasons when the section isn't a season (New Year 2027 and Aboriginal art listings sit in Artistic; BHM has no section): move listings into seasonal sections, have the AI classify per listing with the section as a hint, or add a season field per listing? | 2026-12-20 | Keyword rule on title and tags, with the section as the default. |
| Q2 | Split the Artistic section into several Pinterest boards (New Year Shirts, Aboriginal Art Tees, Line Art Animal Shirts…)? | 2026-12-20 | No: keep one Artistic board. |
| Q3 | When do clicks start steering the 4/2/1 mix? Lean: no shift for the first 8 weeks, then only once each pin type has 20+ outbound clicks. | 2026-12-20 | As leaned: no shift for 8 weeks, then only once each pin type has 20+ outbound clicks. |
| Q4 | Monthly cap for AI scenes (about 9/month at 2 a week, plus retries)? | 2026-12-20 | 15 scenes a month (about 300 Kittl tokens). |
| Q5 | OK to post about 4 public test pins in S2 and S3, and for which listings? Lean: in-season Valentine's or New Year listings. | 2026-12-20 | Yes, using in-season Valentine's and New Year listings. |
| Q6 | Register the Pinterest developer app in the seller's name and record the Standard-access demo video once S1's sign-in works? | 2026-12-20 | Yes. Claude fills the forms in the seller's Chrome and stops at the terms for the seller to accept. |

The two leftover TeePublic pins ("Human In The Loop" and "AI Overlords") were deleted on 2026-12-20 at the seller's request, since neither design is on Etsy. Programmer Humor T-Shirts now holds 4 pins, all linking to Etsy.

Answers now come in through the report artifact (https://claude.ai/artifact/3GpRRucVAe8GPvM3nUyvQu, db collections `answers` and `feedback`). The S4 layout pick is still open.

## Order

1. **S1 first:** Pinterest's review wait is unknown, so start the clock.
2. **Read-only and free spikes in parallel:** S7, S8, S4, S9, S6.
3. **S5** (costs credits).
4. **S2 and S3** once Q5 is answered. They share test pins, and S6's video goes into S3.

## S1 – Pinterest developer app and API access

**Answers:** can a one-person local app get Standard access, and how long does it take? Can Trial access read boards and pin stats for real (non-API) pins?

**Steps:**
1. With the seller (Q6), create the app at developers.pinterest.com, with the redirect URI on the loopback pattern Etsy uses (ADR-0026).
2. Sign in with OAuth from a throwaway script, with scopes `boards:read`, `boards:write`, `pins:read`, `pins:write` and `user_accounts:read`.
3. With Trial access, call list boards, get pin, and pin analytics (impressions, saves, outbound clicks) for the existing Programmer Humor pins.
4. Try creating a pin with Trial access, to confirm it stays sandboxed (visible only to the creator).
5. Record the demo video (OAuth flow and creating a pin) with the seller and submit the Standard-access request.

**Pass:** Trial reads boards and pin stats; the request is submitted and its date noted.

**If it fails:** if Trial can't read stats, the CSV phase reads them through Chrome. Note which.

**Settles:** how pin stats are gathered before approval, and how long until posting can be automated.

**Result:** denied (2026-12-23). The seller will ask for a re-review through a ticket; the API design below follows the policy review of 2026-12-23 (https://claude.ai/artifact/PvAig4to2wEFWYSRM3ypam).
- App "Naturally Inked Studio Pin Scheduler" submitted 2026-12-20, id 1658836. Company website and privacy policy on https://eli-jordan.github.io/naturallyinkedstudio-pins/.
- The form's code requires the privacy URL to contain the company website's second-level domain label (`hostname.split(".").slice(-2,-1)[0]`), so etsy.com as the website needed "etsy" in the privacy URL. Both now sit on the same github.io site.
- The app page shows "Trial access pending" and hides the app secret until approval, so OAuth can't start yet. Pinterest states no wait time.
- **Test token (2026-12-20):** the seller generated a "Production Limited" token on the app page; it is in T3's secret store, never in the repo. The page says the generator gives read scopes only (pins, boards, user_accounts, ads, catalogs), for either environment.
  - Every production call returned 401 with code 3, "Your application consumer type is not supported, please contact support." That covered user_account, boards, pins, a single pin, user and pin analytics, and creating a board.
  - The same token against api-sandbox.pinterest.com returned 401 "Authentication failed", as expected, since sandbox and production tokens are separate.
  - So the API, sandbox included, can't be used before Trial approval. Pinterest's sandbox docs require Trial or Standard access to write in the sandbox.
- **Denied 2026-12-23 12:02 UTC:** Pinterest's email ("Update to your application status") gives no reason; it links the developer guidelines and asks for a ticket under "Pinterest API and Developer Tools" for questions.
  - Likely causes a reviewer could see: the company website is a one-line "pin media" page; the privacy policy sits on github.io, gives only Etsy "Message seller" as contact, has no retention or deletion terms, and says pin stats are stored locally (the guidelines allow storing only campaign analytics); the form marked "Personal API access (single, personal use)".
  - Guideline gaps in the app itself: the guidelines forbid "automated means or scraping" to access Pinterest information, which the interim route uses (Chrome reads stats and uploads the bulk CSV); competitor research needs Pinterest's written OK. Approve all breaks the "choose each Pin" rule; the seller decided on 2026-12-23 to remove it, so pins are approved one by one.

## S2 – Link format and Rich Pins

**Answers:** do Etsy share links keep Rich Pins (title and price)? Can the app build share links itself, or must they come from Etsy's Share button? Is the shop enrolled in Share & Save, and is it eligible from Norway?

**Steps:**
1. In Shop Manager, get share links for 3 listings from the Share button. Compare their parameters (`utm_*`, `share_time`, etc.) with each other and with a plain URL.
2. Check that Share & Save shows the shop as enrolled.
3. After Q5, post 2 pins of the same listing by hand: one with the share link, one with the plain URL. Use different images so it isn't duplicate content.
4. After 24–48 h, check both for Rich Pin product details.
5. **Free extra data:** the 4 Programmer Humor pins were relinked from TeePublic to plain Etsy listing URLs on 2026-12-20. Check whether Rich Pin details appear on them.

**Pass:** the share-link pin shows the Rich Pin, and share links follow a pattern the app can build (or this doc records that they can't).

**Settles:** the pin link format, and whether link creation needs Chrome.

**Result: pass (2026-12-22).** The share-link pin got the Rich Pin, and the app builds share links itself.
- **Share links:** Shop Manager's Share button gives `https://naturallyinkedstudio.etsy.com/<locale>/listing/<id>/<slug>` with no tracking parameters. Etsy's Share & Save FAQ: orders from any URL on `naturallyinkedstudio.etsy.com` are eligible. The subdomain link redirects to `www.etsy.com/listing/<id>/<slug>?etsrc=sdt`. So the app builds `https://naturallyinkedstudio.etsy.com/listing/<id>/<slug>` itself, with no Chrome step (drop the viewer's locale segment).
- **Enrolment:** the seller joined on 2026-12-20 (answered on the report page at 17:20 UTC). Before that the page showed "Join now". Holiday offer: 6.5% back until 2027-01-04 09:00 EST, then 4%. 30-day click window; a later Offsite Ads click takes priority.
- **Test pins (2026-12-20)** for Starry New Year (listing 4625812958) on a new public board "New Years Eve Shirts" (mirrors the shop's New Years Eve section), both marked AI-modified:
  - A, rooftop Nano Banana scene, links to the subdomain URL: pin 1095289571915750739.
  - B, GPT Image flat lay upscaled to 1000×1500, links to the plain www URL: pin 1095289571915750797.
- **Rich Pins:** none yet on pin A or on the relinked Canary pin (about 4 h after relinking). Check all six on or after 2026-12-22.
- **Bonus for S1:** pin pages now load in Chrome and show 30-day impressions, saves and clicks, so Chrome can read stats if the API can't.
- **Stats 2026-12-21 17:20 UTC** (profile grid: impressions / saves / outbound clicks): B 5/0/2, A 6/0/0, Canary 19/0/1, Duke Java 17/0/0, Serving The Algorithm 19/0/1, It works on my cluster 20/0/0. Profile: 26 monthly views.
- **Rich Pins, 2026-12-22 05:20 UTC** (read from Pinterest's pin resource in Chrome): product Rich Pins (site Etsy, price NOK 282.00) on A (share link), B (www link), Duke Java and It works on my cluster. Not yet on Canary or Serving The Algorithm, both relinked the same day. The S3 image pin (share link, published 10 h earlier) has only "classifier data" so far. The profile grid marks Rich Pins with an Etsy label.
- **Stats 2026-12-22 05:20 UTC** (impressions / saves / outbound clicks): B 13/0/2, A 13/0/0, Canary 26/0/1, Duke Java 22/0/0, Serving The Algorithm 24/0/1, It works on my cluster 25/0/0, S3 image 8/0/0. Profile: 26 monthly views.
- **Check-in 2026-12-22 17:20 UTC:** no change on Canary, Serving The Algorithm or the S3 image (still "classifier data"). The first live app pin (Groovy, linked without a slug) now has the Etsy label in the profile grid. Stats: B 17/0/2, A 17/0/0, Canary 28/0/1, Duke Java 24/0/0, Serving The Algorithm 26/0/1, It works on my cluster 27/0/0, S3 image 13/0/0, live Groovy pin 12/0/0.
- **Check-in 2026-12-23 05:20 UTC:** the S3 image and video pins now have the product Rich Pin (NOK 282.00); Canary and Serving The Algorithm still don't (their links are plain www URLs relinked on 2026-12-20). Stats: B 18/0/2, A 18/0/0, Canary 29/0/1, Duke Java 25/0/0, Serving The Algorithm 27/0/1, It works on my cluster 28/0/0, S3 image 14/0/0, S3 video 0/0/0, live Groovy pin 13/0/0. Profile: 249 monthly views (26 the day before).

## S3 – CSV bulk upload via GitHub Pages, driven by Claude in Chrome

**Answers:** does Pinterest's bulk CSV accept GitHub Pages URLs for images and video? Do future publish dates fire? Can Claude in Chrome do the upload without help? Single-pin pages hung in this Chrome on 2026-12-20, so reliability is a real question.

**Steps:**
1. Create a public repo with Pages turned on, with a name agreed with the seller (e.g. `pin-media`).
2. Push one S4 pin image, the S6 video and its cover image. Check the URLs return the right content type.
3. Write a 2-row CSV with title, description, link, board, media URL, video thumbnail, a publish date 1–2 days out, and keywords.
4. Have Chrome upload it through Pinterest's bulk-create page.
5. Check both pins publish on their dates with the right link, board and media.
6. Time the whole run and note any manual steps.

**Pass:** both pins publish as scheduled, and Chrome finishes without help. Note the Pages deploy delay.

**If it fails:** fall back to Chrome filling Pinterest's "Create Pin" page (up to 10 scheduled pins, 30 days ahead), which needs no hosting.

**Settles:** the interim posting route.

**Result: pass (2026-12-23).** Both pins published on time from GitHub Pages media, and Chrome did the upload without help. A publish date with no time zone is read as UTC.
- **Media:** commit 565447c in the Pages repo, under `media/s3/`:
  - a plain 2:3 mockup with a small logo top left (pattern 3);
  - the S6 slideshow re-rendered without text overlays, which opens on the model shot (pattern 1);
  - its cover image.
- **Pages:** all three served 200 with the right content types (`image/jpeg`, `video/mp4`) within about 2 minutes of the push.
- **CSV:** 2 rows (`scratchpad/s3/s3-pins.csv`) with the columns Title, Media URL, Pinterest board, Thumbnail, Description, Link, Publish date and Keywords.
  - Both pins go to the board New Years Eve Shirts and link to the Share & Save subdomain URL of the Starry listing.
  - Publish dates are `2026-12-21T19:00:00` (image) and `2026-12-22T19:00:00` (video), with no time zone given. S3 records which zone Pinterest uses.
- **Upload:** Chrome found the page at Settings → Bulk create Pins (`/settings/bulk-create-pins`); the Create menu and the pin builder have no bulk option. The upload needed no help, and Pinterest replied "Upload successful… usually takes about 2 hours", with errors sent by email.
- **Check-in 2026-12-21 05:20 UTC:** both pins appear under profile → Created → Scheduled Pins ("2 Pins · Only visible to you", marked 0d and 1d), each showing its media: the plain mockup and the video's model-shot cover. No error email from Pinterest (Gmail, last 3 days: only the developer-app receipt).
- **Check-in 2026-12-21 17:20 UTC:** both still under Scheduled Pins (0d and 1d), not yet due; still no error email.
- **Image published 2026-12-21 19:07:24 UTC** (pin 1095289571915840577) for a CSV time of `2026-12-21T19:00:00`, so Pinterest reads a time with no zone as UTC (not Oslo, the browser's country, and not New York). It went to New Years Eve Shirts, links to `naturallyinkedstudio.etsy.com/listing/4625812958/new-years-eve-shirt-starry-night-shirt`, and shows the plain 1000×1500 mockup.
- **Effect on the live app:** `bulk_csv` writes New York wall-clock times with no zone, so Pinterest posts every live pin 5 h early (20:00 UTC = 15:00 New York). The first live week shows it: Monday's pin (`2026-12-21T22:00:00`, meant as 22:00 New York) published as soon as the upload was processed, at 22:38 UTC, because 22:00 UTC had already passed. Fix: write the CSV time in UTC.
- **Video published 2026-12-22 19:05:40 UTC** (pin 1095289571915920519) for `2026-12-22T19:00:00`: board New Years Eve Shirts, the same Share & Save link, a 9.5 s video, and the cover is the model shot from the Thumbnail URL (Pinterest's 1000×1500 cover image matches `starry-new-year-slideshow-cover.jpg`). Pinterest stores it as an Idea-style video pin (`story_pin_data`, `is_video` false), so a read-back can't rely on `is_video`.
- **Side finding:** the account switcher still shows "EKJTees" under the display name, probably the business name in account settings.


## S4 – App-made 2:3 pin from square mockups

**Answers:** what does a 1000×1500 pin built from square 2048 mockups look like? Can graphic components (sizes 50–2048) make it without a new canvas shape? The canvas is square-only today (`config/media.py`).

**Steps:**
1. For 3 listings (programmer, Christmas or New Year, Aboriginal art), render 2 layouts each:
   - (a) the mockup cropped to fill the frame;
   - (b) the full mockup with a colour band top and bottom.
2. Give each layout a 2–5 word headline, a call to action ("Shop on Etsy" / "Gift idea") and a small logo.
3. Use a graphic component through the existing renderer, in a scratch copy of the workspace, not the live one.
4. Show the seller the 6 images side by side at feed size (~236 px wide) and at full size.

**Pass:** the seller picks a layout they'd post, and the headline is readable at feed size. Note the render time.

**Settles:** the pin template, and whether a new canvas shape or a custom render path is needed.

**Result: build side passes (2026-12-20); the seller's layout pick is pending.**
- **What was built:** two 1000×1500 graphic components in a scratch workspace: `pin-fill` (the mockup fills the frame, with a bottom panel holding the headline and call to action, and a round logo badge) and `pin-band` (the mockup between colour bands, headline on top, call to action and logo below). The app's warm Node `LayerRenderer` drew them at (1000, 1500) with no base image.
- **Pins made:** one of each layout for a programmer, a New Year and an Aboriginal-art listing.
- **Render time:** 0.46–0.72 s per pin warm, 0.91 s cold.
- **Readability:** the headlines read clearly at feed size (236 px).
- **Square limit:** only the media entry is square (`CanvasShape = Literal["square"]`). Production needs a 2:3 canvas entry or a thin render path that calls `LayerRenderer` directly. One component per layout is the template.
- **Gotchas:**
  - Cached renders have the colour name burned in at the bottom left, so production pins need label-free renders.
  - Variable values feeding factor-100 attributes are in editor units (58, not 0.58).
  - The fill layout needs a crop focus per mockup; the centre crop cut the programmer design's text.
  - None of the Aboriginal listings had cached renders, so that mockup was made by hand in Pillow.
- **Evidence:** the delegate's scratchpad, `pins/out/` (`pin-*-fill.png`, `pin-*-band.png`, `contact-feed-236px.png`, `contact-full-size.jpg`, `timings.json`) and `pins/ws/graphic-components/pin-fill.yaml` and `pin-band.yaml`.
- **Decision:** the pin template is a 1000×1500 graphic component drawn by the existing renderer. No new renderer is needed.
- **Layout research (2026-12-20):** a delegate studied 52 real Pinterest pins from Etsy t-shirt shops ([report](https://claude.ai/artifact/6h1eJFAasiiBM2ivrvzBxQ)).
  - Of the 48 that link to a shop, 42 have no text beyond the shirt print. The 4 with a headline got 1–2 saves each.
  - Two thirds of the saved pins are model shots or tight flat lays on a plain background, full-bleed 2:3, with the print filling 40–50% of the width.
  - Suggestion: photo-first pins. Drop the big headline and the "Shop on Etsy" / "Gift idea" pills, put a small logo top left (keep the lower-right corner clear), and test photo only against photo plus a bottom strip of 5 words or fewer for 2–3 weeks. Keywords go in the pin title and description.
  - Limits: only 13 Etsy-linked pins had 100+ saves, seasonal 2027 pins are only weeks old, and results were personalised to the seller's account.
  - **Seller's pick (2026-12-20, in chat): use layouts that match patterns 1–4.**
    - pattern 1: the print on a person (model shot, front or back);
    - pattern 2: a tight flat lay with one prop;
    - pattern 3: a plain 2:3 mockup;
    - pattern 4: the artwork alone on a flat colour field.
  - **Design change:** the "4 app-made + 2 AI-scene" mix maps onto these. App-made pins are patterns 3 and 4, cropped from existing mockups or drawn from the print file. AI-scene pins are patterns 1 and 2. No headline or CTA pills; a small logo top left. Pattern 4 pins tend to be saved as art, so they count as reach, not sales.

## S5 – AI scenes (Kittl first)

**Answers:** can Kittl make vertical lifestyle scenes with the real design undistorted? What does each scene cost in credits?

**Steps:**
1. Check the Kittl credit balance against the 10-credits-a-day rule.
2. Make 4 vertical 2:3 scenes for 2 listings (one programmer tee, one seasonal), with the design as a reference.
3. Judge each at normal viewing size only: is the design undistorted, and are the garment and print believable?
4. Compare the print against the original art for stretching.
5. Record the credits used.

**Pass:** at least 3 of 4 are usable, and the credits per usable scene are known.

**If it fails:** try Kie Nano Banana 2K. If that fails too, the AI-scene slots become app-made pins for now.

**Settles:** the AI-scene provider, the cost per scene, and Q4.

**Result:** pass, 4 of 4 usable (2026-12-20).

- Balance before: 6205 tokens (6000 monthly, 200 a day), far above the 10-a-day rule.
- Designs: `it-works-on-my-cluster` and `new-year-2027-starry-new-year`, downscaled to 2048 px and uploaded to Kittl as reference images.
- Scenes, all 2:3 with one reference image each:

  | Model | Scene | Output | Cost |
  |---|---|---|---|
  | Nano Banana 3 2K | developer at home desk, grey tee | 1664×2496 JPEG | 20 |
  | Nano Banana 3 2K | rooftop New Year's party, navy tee | 1664×2496 JPEG | 20 |
  | GPT Image 2 SD | flat lay on a desk, black tee | 832×1248 PNG | 20 |
  | GPT Image 2 SD | flat lay with New Year props, navy tee | 832×1248 PNG | 20 |

- At normal size every print matches the original: same text, layout and colours, no visible stretch. Close crops show redrawn line detail (the Starry swirls, the cluster lettering), but nothing a pin viewer would notice.
- Each scene took about 30–90 s.
- GPT Image 2 SD comes out below the 1000×1500 pin size, so it would need an upscale. Nano Banana 3 2K comes out above pin size for the same 20 tokens.
- **Decision:** AI scenes use Kittl Nano Banana 3 2K, at 20 tokens a scene, with Kie Nano Banana 2K as the fallback. 9 scenes a month plus retries is about 200–300 tokens, around 4% of the monthly allowance.
- Files: `scratchpad/s5/s5-contact.jpg` (the 4-up sheet) and the full-size results next to it.

## S6 – Local slideshow video

**Answers:** can the app encode an MP4 locally? PyAV is already a dependency (`av>=15`), but so far it only reads video.

**Steps:**
1. With PyAV, render an 8–10 s, 1000×1500, 30 fps H.264 MP4 with no audio:
   - 3–4 stills (S4 pins, S5 scenes) with a slow zoom or pan;
   - a cut every 2–3 s;
   - a headline overlay and a logo end card.
2. Check that PyAV's bundled FFmpeg has an H.264 encoder. If not, try an ffmpeg binary.
3. Check the file meets Pinterest's video specs.
4. Hand the file to S3.

**Pass:** it encodes in under 30 s, plays smoothly, and Pinterest accepts it in S3.

**Settles:** the video renderer, and whether it needs a new dependency.

**Result: pass on everything checkable locally (2026-12-20). Pinterest acceptance waits on S3.**
- **What was built:** a 9.5 s slideshow for the New Year listing: three 2:3 crops of 2.5 s each, with a slow zoom or pan; headline and call-to-action overlays; a 2 s logo end card.
- **Encoders:** PyAV 18.1.0 (locked; `av>=15`) bundles `libx264` and hardware H.264/H.265 encoders, so no ffmpeg binary is needed.
- **Output:** MP4 with faststart, H.264 High profile, yuv420p, 1000×1500, 30 fps, no audio, 285 frames, 3.6 MB. It encoded in 11.8 s including frame drawing. That meets Pinterest's specs.
- **Follow-ups:**
  - Overlays must avoid the design (the bottom panel covered the design's text on one shot).
  - libx264 is GPL, which doesn't matter for a local-only app.
  - Playback smoothness hasn't been watched yet.
- **Evidence:** the delegate's scratchpad, `pins/video/slideshow-new-year.mp4`, `frames-strip.jpg` and `pins/slideshow.py`.
- **Decision:** the video renderer is PyAV plus Pillow frames, with no new dependency.

## S7 – Etsy data for picking listings

**Answers:** do the selection rules have the data they need?

**Steps** (read-only, with the live token):
1. Fetch 5 of the shop's own listings and check for `views`, `num_favorers` and `original_creation_timestamp`. The app's `Listing` model drops these fields today.
2. Check that receipts older than the 30-day `FIRST_LOOKBACK` can be fetched, back to the shop's start in October 2026.
3. Count buyers by shipping country from the 13 orders, to check the 8pm US Eastern default.

**Pass:** all three fields come back, the backfill works, and the country split is known.

**Settles:** the best-performer and newest-listing rules, and the default posting time.

**Result: pass (2026-12-20).** All read-only: a delegate called `listings/batch` with the API key only. It made one receipts call using the stored access token, which was still valid, so no refresh happened.
- **Fields:** all 86 active listings return `views`, `num_favorers`, `original_creation_timestamp` and `creation_timestamp`. `creation_timestamp` moves when a listing is renewed or edited, so the newest-listing rule must use `original_creation_timestamp`.
- **Top listings by views:** In The End It Doesn't Even Compile (218 views, 4 favourites), Christmas Excel Tree (54), Fish Shell (31), Duke Java Developer (27), Merry Year-End Close (26).
- **Backfill:** `GET /shops/{id}/receipts?min_created=2026-09-01` returned all 13 receipts the shop has had (2026-11-05 to 2026-12-17), 3 of them older than 30 days. `state.db` also keeps all 13 orders, but its payload has no country; only the receipts call does.
- **Countries:** all 13 buyers are in the US, spread over 12 states and every US time zone. 8pm Eastern stays the default. Order times range from 05:28 to 23:09 Eastern, so they don't point to a better hour.
- **Decision:** fetch views, favourites and `original_creation_timestamp` from Etsy for the selection rules. Best performer = orders (receipts, backfilled), then views and favourites. Posting time default confirmed.

## S8 – Seasons and boards against real listings

**Answers:** how often is a listing's section not its season? Does "boards mirror sections" work?

**Steps:**
1. List every active listing (and drafts close to going live) with its section, title and tags.
2. Give each a season twice: from the section alone, then by AI classification of title, tags and section.
3. Count the disagreements, and list the sections that mix niches (expect Artistic).

**Pass:** a table the seller can decide Q1 and Q2 from.

**Settles:** Q1, Q2 and the season-detection design.

**Result: pass (2026-12-20).** All 118 listings were read from the read-only `listing_index` cache: 86 active and 32 local drafts.

| Section | Active | Draft |
|---|---|---|
| Artistic | 10 | 22 |
| Christmas | 24 | 0 |
| Geek Humor | 19 | 0 |
| New Years Eve | 17 | 0 |
| Black History Month | 15 | 0 |
| Valentine's Day | 0 | 9 |
| Customized | 1 | 0 |

- **Season by section vs by title and tags:** they disagree on 5 of 118 listings. Every listing in a seasonal section belongs to that season. The misses are 4 active Geek Humor "coding dad" shirts (Father's Day) and 1 Aboriginal-art draft (Mother's Day, "Mama Bird"). A keyword rule on title and tags would catch them; full AI classification isn't needed. Earlier worries were wrong: New Year and BHM listings already sit in their own sections.
- **Mixed sections:**
  - **Artistic:** Australian/Aboriginal dot art (1 active, 18 drafts), line-art wildlife (4), Japanese art (3), raccoon art (3), vintage nature (3 drafts).
  - **Geek Humor:** dev/sysadmin humour (8), coding × music parody (5), coding dad (4), AI humour (2).
- **Suggested split:** once the Aboriginal drafts go live, an "Australian/Aboriginal art" board plus one general art board. A board per small niche would be too thin.
- **Full tables:** the delegate's scratchpad, `pinterest-spikes-s7-s8/s8_seasons.md` and `.csv`.
- **Decision pending the seller:** Q1 and Q2.

## S9 – Pinterest keyword sources for the SEO skill

**Answers:** which free keyword signals can the Pinterest SEO skill gather?

**Steps:**
1. In the seller's Chrome (logged in), for 5 seed terms ("programmer shirt", "accountant gift", "valentines shirt", "new years eve shirt", "aboriginal art"), record Pinterest's search autocomplete and related-search ("guided search") suggestions. Note the internal endpoint and the response shape.
2. Open Pinterest Trends for 2 of the terms and record what it shows (relative interest, growth, region).

**Pass:** a usable list of long-tail phrases per seed, plus a note on how fragile each source is. Like the Etsy autocomplete, these are internal endpoints, not an official API.

**Settles:** the keyword research steps for the Pinterest SEO skill.

**Result: pass (2026-12-20).** Run in the seller's logged-in Chrome.
- **Autocomplete:** `GET /resource/AdvancedTypeaheadResource/get/?source_url=/&data={"options":{"pin_scope":"pins","autocomplete_request_surface":0,"count":15,"term":"…"},"context":{}}`, called by `fetch` from a pinterest.com page with `X-Requested-With: XMLHttpRequest` and `X-Pinterest-AppState: active`. It returns up to 12 query suggestions. A bare fetch without those headers got "Invalid Resource Request". Examples:
  - **programmer shirt:** funny programmer shirt, programmer t-shirt, t-shirt for programmer, programmer shirt design
  - **accountant gift:** accountant gift ideas, accountant gift basket, gift ideas for accountant, accountant gift ideas women
  - **valentines shirt:** valentines shirt for men, valentines shirts for women, valentines shirt ideas
  - **new years eve shirt:** new years eve shirts funny, new years eve shirt ideas for couples, new years eve shirts for kids
  - **aboriginal art:** aboriginal art animals, aboriginal art dot painting, aboriginal art australian, aboriginal art symbols
  - **black history month shirt:** black history month shirts for women, black history month shirts for teachers, black history month shirt outfit
  - **funny christmas shirt:** funny christmas shirts for women, funny christmas shirts family, funny christmas shirt sayings
- **Guided-search chips:** on the search results page these sit in the `[aria-label="Search filters and refinements"]` region, read from the DOM. They aren't in the server HTML, so collecting them takes a navigation per term. Examples:
  - **accountant gift:** Ideas, Ideas women, Funny, Basket, Tax, Card, Box…
  - **valentines shirt:** Kids, Teacher, Nurse, Cat, Mama, Men, Matching, Christian…
  - **new years eve shirt:** Ideas funny, Ideas for couples, Family, Baby, Mens, Outfit…
  - **aboriginal art:** Dot painting, Animals, Australian, Symbols, Contemporary, Goanna, Turtle…
  - **programmer shirt:** only Design, Funny
- **Pinterest Trends** (trends.pinterest.com, logged in):
  - region selector (US available);
  - growing, seasonal, top monthly and top yearly tabs;
  - include/exclude keyword filters and CSV export;
  - relative search-volume bars with weekly, monthly and yearly change, plus "predicted peak" markers.
  It's good for timing seasonal batches, not for exact volumes.
- **Fragility:** autocomplete and chips are internal endpoints and DOM, not an official API, so they can change without notice (as with the Etsy autocomplete). Trends is a UI page that Chrome has to drive.
- **Pin titles:** search results for "programmer shirt" show competitor pins linking to Etsy with keyword-stuffed titles ("Coffee Powered Coding T-Shirt | Funny Programmer Battery Tee").
- **Decision:** the SEO skill uses autocomplete (cheap, many terms) and chips (audience modifiers such as women, teacher, couples, family) for long-tail pin titles, and Trends for seasonal timing.

## Not spiked (monitor after launch)

- **Freshness and spam:** does Pinterest treat a new image of a repeated listing as fresh? Does 1 pin a day of repeated URLs draw spam flags? Watch for strikes and drops in impressions.
- **Approval rule:** does approving a weekly batch satisfy "the user chooses each pin"? Low risk; make sure the S1 demo video shows the approval step.
