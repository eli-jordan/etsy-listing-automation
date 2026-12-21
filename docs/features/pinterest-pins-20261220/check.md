# Weekly Pinterest pins: the first real week

The seller runs these steps with the orchestrator once the stack is merged and deployed to the
live app (plan, *PR 14*, P7). Each step says what to look at; write what happened on its
**Result:** line, with the date. A failed step goes back to the PR that owns it (plan,
*Delivery sequence*).

Before starting, do the one-time setup in the [guide](../../guides/pinterest-pins.md):
`pinterest.yaml` with `posting.pages_clone`, the logo, Chrome signed in to Pinterest, and
Pinterest pushes on.

## The five steps

### 1. A pin week builds and the ready push arrives

The app builds the coming week (the Monday after today) once its prepare time has passed.
`schedule.prepare` takes only `sat-09:00`, `sun-09:00` or `fri-18:00`, so there is no "a few
minutes from now". Run this step on or after the prepare day. If it's already Saturday after
9:00 and prepare is `sun-09:00`, pick "Sat, 9:00 am" under Settings → Schedule and the
build starts within 5 minutes.

Look at:

- a T3 thread "Pinterest pins · <Mon> – <Sun>" in the agent's T3 project, whose first message
  names the `pinterest-week` skill and the run folder;
- `.state/pinterest/<week>/run/` in the workspace: `brief.txt`, `shortlist.json`,
  `boards.json`, `mix.json`;
- the agent running `etsy-listings pinterest pin add` once per slot and ending with
  `week ready`;
- the push "Next week's N pins are ready" on the iPhone; tapping it opens the Pinterest page.

**Result:**

### 2. Review on the phone

In the Home Screen app, on the Pinterest page: approve some pins, skip one, change one image
(an app-made choice, and one AI scene if the month has scenes left), and change one board.

Look at: each change sticks after pulling to refresh; the changed image re-renders with the
logo top left; an AI remake shows Remaking, then the new scene, and the pin is back to review.

**Result:**

### 3. The post turn uploads; the verify turn marks pins scheduled

About 10 minutes after the last approval the app sends a post turn into the week's thread.

Look at:

- the agent copying the images into the Pages clone under `media/<week>/`, pushing, and
  waiting until each image URL returns 200;
- Pinterest's "Upload successful" on Settings → Bulk create Pins in Chrome;
- the agent ending with `week uploaded`; the pins show Uploading;
- within a few minutes, the first verify turn ending with `week verified`; found pins show
  Scheduled, and any still missing wait for the next check (backoff up to about 3 h 40 min);
- no email from Pinterest reporting CSV errors.

**Result:**

### 4. The first pin posts with Share & Save and a Rich Pin

Look at the first pin on Pinterest at its slot time:

- it is live at the slot's time and shows the right image, title, description and board;
- its link opens the listing on `naturallyinkedstudio.etsy.com` (Share & Save). The app
  builds it as `/listing/<id>` with no slug; spike S2 only tried links with one;
- after Pinterest's scrape (24–48 hours) it shows Rich Pin product details (title and price);
- the app shows the pin as Posted.

**Result:**

### 5. Monday's read-back records the pin's link

The Monday after the first pin posts, at 9:00 on the PC's clock, the app sends a readback
turn.

Look at: the agent ending with `week readback`; the pin's **On Pinterest ↗** link in Pin
details opens the right pin; Pin stats shows its impressions, saves and outbound clicks.

**Result:**

## Left open by earlier PRs

### The Kittl model for AI scenes

The AI-scene turn generates with Kittl's Nano Banana 3 2K (model id
`cmxera3wh0plk0hcmm81hymap`, 20 tokens), as spike S5 chose. Check it does so on the real
Kittl, and that the scene is at least 1000 × 1500 (2:3).

**Result:**

### The verify turn's page for scheduled pins

The skill's *Turn: verify* sends the agent to the profile's **Created** tab and its
"Scheduled Pins" row (`https://<locale>.pinterest.com/<account>/_created/`), since
`/_scheduled/` redirects to the home feed. Check the verify turn finds every uploaded pin there
and ends with `week verified`, end to end.

**Result:**

### Pinterest search suggestions in `pinterest-seo`

The `pinterest-seo` skill types each phrase into Pinterest's search box in Chrome and keeps
the suggestions. Check the agent gets suggestions for a listing with no variants, and that
`etsy-listings pinterest seo set` stores 3–5 variants.

**Result:**

### What Pinterest Analytics shows

The read-back matches pins by title, board and date, and treats each read's counts as running
totals for the weekly gains. Check that Analytics shows:

- each pin's full title, not a cut-off one;
- each pin's board;
- publish dates in the account's time zone;
- counts that grow from one Monday to the next (running totals), not counts for that week
  only.

**Result:**

### The slideshow on the iPhone

Open a video pin in the Pinterest page on the iPhone, in Safari and in the Home Screen app.
Check it plays, and that the cover shows before it plays.

**Result:**

### The bulk CSV's time zone and video cover

The CSV's `Publish date` has no time zone; the app writes the slot in
`posting.account_time_zone` (spikes, *S3*). Check:

- the time zone Pinterest applies to `Publish date`: a pin set for 20:00 US Eastern shows that
  time in the scheduled list and posts then;
- whether a video pin's cover comes from the `Thumbnail` column, or Pinterest picks a frame.

**Result:**

### Rich Pins and Share & Save on the first pin

Spike S2's Rich Pin check was still due when the stack was written. On the first pin, check
the Rich Pin product details appear, and that the link is the shop's subdomain address, which
Share & Save counts. Covered with step 4; record anything step 4 didn't.

**Result:**
