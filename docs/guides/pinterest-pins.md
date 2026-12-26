# Weekly Pinterest pins

Each week an agent picks next week's pins, you review them on the Pinterest page, and the
agent puts the approved ones on Pinterest's schedule with a bulk CSV. See the
[spec](../features/pinterest-pins-20261220/spec.md) for what the feature does and the
[technical design](../features/pinterest-pins-20261220/technical-design.md) for how.

You need:

- the live server running on the PC (the Servy service `etsy-listings-server`, port 8000);
- T3 Code, with the T3 project custom designs use set up (Admin → Custom designs → **T3
  project setup** reads Ready);
- Chrome with Claude in Chrome, signed in to the shop's Pinterest account;
- the Kittl connector in T3 Code, for AI scenes;
- a local clone of the GitHub Pages repo `eli-jordan/naturallyinkedstudio-pins`, with git
  able to push to it from a terminal.

## One-time setup

### 1. Write `pinterest.yaml`

The settings live in `pinterest.yaml` at the workspace root, beside `settings.yaml`. The app
writes the file the first time you save anything on the Pinterest page's **Settings** or
**This Year** tab. Do that first, then edit the file. The first save also copies the custom
designs agent (T3 project, provider, model and options) into the `agent` section.

Settings and This Year cover the schedule, the What to pin split, the AI scene budget and the
occasions. Set these keys in the file by hand:

| Key | Default | Set it to |
|---|---|---|
| `posting.pages_clone` | `null` | The folder of your local clone of the Pages repo, in quotes: `"C:/Users/Admin/code/naturallyinkedstudio-pins"`. While it is `null`, every post turn fails with "Pinterest posting needs the Pages site's folder on this PC". |
| `posting.pages_repo` | `eli-jordan/naturallyinkedstudio-pins` | Leave it, unless the repo moves. |
| `posting.pages_url` | `https://eli-jordan.github.io/naturallyinkedstudio-pins/` | The address the repo's Pages site serves. Pinterest fetches each pin's image from here. |
| `posting.link_base` | `https://naturallyinkedstudio.etsy.com/listing/` | Leave it: links on the shop's subdomain count for Share & Save. |
| `posting.account_time_zone` | `America/New_York` | The zone of the publish dates the agent compares with Pinterest when it verifies and reads back pins. The CSV's publish dates are always UTC, the zone Pinterest reads them in. |
| `agent.t3_project` | the custom designs project | The T3 project the week's thread starts in. Empty means the workspace folder. |
| `agent.provider`, `agent.model`, `agent.options` | copied from custom designs | The agent that runs the week. |
| `agent.timeout_minutes` | `60` | How long a turn may run before the app stops waiting. |
| `logo` | `common-media/pinterest-logo.png` | The logo file, relative to the workspace. |

The app reads the file on each use, so there is no restart.

### 2. Add the logo

Put the shop's logo at `common-media/pinterest-logo.png` in the workspace (or where `logo`
points). Each pin gets it 120 × 120 px, 40 px from the top-left corner, fitted inside that
square, so a square PNG with a transparent background works best. Without the file, pins go
out with no logo.

### 3. Sign Chrome in to Pinterest

The agent uses Claude in Chrome to upload the CSV, check the scheduled pins, read Pinterest
Analytics and look up search suggestions. Sign in to the shop's Pinterest account in that
Chrome and stay signed in. The agent never signs in or types a password. When Chrome is
signed out, its turn fails and you get a push saying so.

### 4. Check the agent can push to the Pages repo

In a terminal, run `git -C "<pages_clone>" pull --ff-only` and `git -C "<pages_clone>" push`.
Both must work without a prompt. The agent pushes with the shell's own git credentials; the
app holds no GitHub token.

### 5. Turn on Pinterest pushes

Admin → Notifications → **Pinterest pins** is on by default. It applies to every device that
has notifications on (see [Notifications on the iPhone](iphone-notifications.md)).

### The skills

The agent uses two skills from the repo: `pinterest-week` for each turn and `pinterest-seo`
for a listing with no unused wording. You don't link them into the T3 project. Each turn's
message names both `SKILL.md` files in the checkout that runs the server, and how to run
`etsy-listings` from it.

## Each week

1. At the prepare time (Saturday 9:00 by default, on the PC's clock) the app builds next
   week's shortlist and starts the week's T3 thread, "Pinterest pins · Dec 28 – Jan 3".
2. The agent adds one pin per slot and ends the build. You get "Next week's 7 pins are
   ready".
3. On the Pinterest page, approve, skip, change images, words or boards, and fill empty days.
   Until Sunday's pin posts, this week's last pins stay on show above next week's.
4. About 10 minutes after your last approval, the agent copies the images to the Pages repo
   and uploads the CSV. It then checks the pins are scheduled on Pinterest: within a minute or
   so, then with longer waits while any is still missing. Pins show Uploading until it finds them.
5. Each pin posts at its slot time (8 pm US Eastern by default).
6. Monday at 9:00 the agent reads back the last 4 weeks' links, boards and stats. Pin stats
   shows them.

A pin that isn't approved more than 3 hours before its slot doesn't post that week.

## What each push means

A push about one pin opens that pin's page; the others open the Pinterest page.

| Title | Text | Means |
|---|---|---|
| Pinterest | Next week's 7 pins are ready | The agent finished the build. Review the week. |
| Pinterest | 5 of 7 pins ready, 2 days to fill | The build ran past `agent.timeout_minutes`. Review what's there and fill the empty days. It says "slots" instead of "days" when some days have two pins. |
| Pinterest | 3 Pinterest pins still to review | Sunday 6 pm on the PC's clock, once, while any pin still waits for you. |
| A Pinterest pin didn't post | *Pin title*: *reason* | The check after the upload didn't find this pin among the scheduled pins. It is back to Approved, and the next upload tries it again while its slot is more than 3 hours away. |
| Pinterest posting needs you | The agent didn't finish posting in time. Check Chrome and T3 Code, then Try again. | A post or verify turn ran past `agent.timeout_minutes`. |
| Pinterest posting needs you | T3 Code didn't take the post turn (or verify turn) | The app couldn't send the turn to the week's thread. Check T3 Code is running. |
| Pinterest posting needs you | *the agent's reason* | The agent couldn't finish a post or verify turn: Chrome signed out, `pages_clone` not set, a refused git push, images the Pages site didn't serve. Fix it, then tap **Try again** on the Pinterest page, or wait: the app tries again by itself after 30 minutes. |
| Next week's Pinterest pins need you | *the agent's reason* | The agent couldn't finish the build. The week goes to review as it stands when the build times out. |
| A Pinterest remake needs you | *the agent's reason* | The agent couldn't make the new AI scene you asked for (Kittl failed its check twice, or couldn't be reached). The pin keeps its image. |
| A Pinterest remake needs you | The new AI scene didn't arrive in time. The pin keeps its image. | A remake ran past `agent.timeout_minutes`. |
| Pinterest stats need you | *the agent's reason* | The agent couldn't finish Monday's read-back. Next Monday's covers the same pins. |
| Pinterest stats need you | T3 Code didn't take the readback turn: *error* | The app couldn't send Monday's read-back to the thread. |
