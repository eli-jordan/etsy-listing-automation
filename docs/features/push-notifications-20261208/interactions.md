# Push notifications interactions and prototype reference

Status: design agreed 2026-12-08. This document records the behaviour a screenshot can't
explain and says which prototype code to copy. The [spec](spec.md) owns what pushes and when;
where the two disagree, the spec wins and this document is corrected.

The source is the marver board **Push notifications and badge**, built from
[`src/ui/design/scenes/push-notifications/`](../../../src/ui/design/scenes/push-notifications/).
Run `npx marver dev` from `src/ui`, open the printed URL, select the board and press **P** to
play. Start on **Lock screen at 10:00** or **Home Screen badge**. Every frame is 390 × 844
(`mobile`).

| Frame | Shows | Taps go to |
|---|---|---|
| **Lock screen at 10:00** | One push of each kind: the roll-up, a summary, one order, an alert | Orders · Needs you; the order; Connected shops |
| **Home Screen badge** | The Listings icon with the badge | Dashboard |
| **Dashboard** | Where the app opens once the card is answered | Tab bar |
| **Dashboard with the one-time card** | The card above the listing counts | iPhone asks; Dashboard |
| **iPhone asks** | iOS's permission alert over the card | Admin on; Admin blocked |
| **Admin · Notifications, off** | Off on this iPhone | iPhone asks |
| **Admin · Notifications, on** | On: test, switches, roll-up time, devices | Lock screen (test); Admin off |
| **Admin · Notifications, blocked** | After Don't Allow | Admin on (Check again) |
| **One order opens its page** | Where a single-order push lands | Orders |
| **Orders · Needs you** | Where a summary or the roll-up lands | The order |
| **Alert opens what fixes it** | The Etsy sign-in alert's target | Tab bar |

Buyers, receipt numbers and dates in the frames are fixtures.

## What to copy and what not to

- **Copy**: the one-time card (`TurnOnCard` in `_parts.tsx`, styles `.pn-card*` in
  `_push.css`); the Notifications section's layout (`admin-on.tsx`, `admin-off.tsx`,
  `admin-denied.tsx`, styles `.pn-state`, `.pn-actions`, `.pn-group`, `.pn-toggle`, `.pn-row`,
  `.pn-time`, `.pn-steps`); the `Toggle` row built on the app's `box-toggle` switch; the push
  wording on the lock screen.
- **Don't copy**: anything in `_ios.css` (it draws iOS itself: lock screen, Home Screen,
  permission alert); `PhoneApp`, `PhoneAdmin` and `Dashboard` (stand-ins for the real shell,
  Admin page and Dashboard); the orders list and order page frames (stand-ins for screens that
  already exist).
- **The orders screens in the mockup are out of date.** Their styles don't match the current
  Orders list and order page. They only show where a push lands. Do not change the app's
  Orders screens to match them.
- **The Admin chips in the mockup are simplified.** The real phone Admin keeps its chips and
  their order; the new **Notifications** chip goes after **Connected shops**. On the desktop,
  Notifications is the first item under **Settings** (before AI): its switches live in
  settings.yaml, and the desktop list groups sections by the file they save to.

## The one-time card

Shows on the Dashboard, under the page head and above the listing counts, only when all hold:

- the page runs as the Home Screen app (`display-mode: standalone`, or
  `navigator.standalone` on iOS);
- the browser has push (`PushManager` in `window` and a service worker registration);
- this device has no subscription the server knows;
- the card hasn't been dismissed on this device.

Content: the app icon, the title "Know when an order needs you", **Turn on notifications**
(primary) and **Not now** (ghost). No body text (the seller removed it on the board).

- **Turn on notifications** runs [Turning on](#turning-on). The card disappears once the
  subscription is saved, and the app goes to Admin → Notifications.
- **Not now** hides the card on this device for good (`localStorage`, wrapped in try/catch; a
  storage failure just shows the card again next time). Admin still has the switch.
- If permission is already `denied` (turned off in Settings earlier), the card doesn't show.

## Turning on

One tap, then iOS's own alert. The app:

1. asks `Notification.requestPermission()` inside the tap handler (iOS refuses outside a user
   gesture);
2. on `granted`, subscribes with the server's VAPID public key
   (`registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })`);
3. sends the subscription to the server, which stores it as this device;
4. sets the badge to the current needs-you count;
5. shows Admin → Notifications, **On for this iPhone**.

On `denied`, it shows the blocked state. On `default` (the alert was dismissed some other way),
nothing changes and the button stays.

While steps 1–3 run, the button shows a spinner and is disabled. A failure in step 2 or 3 shows
an `adm-warn` line above the button, "Couldn't turn on notifications: <reason>", and the button
stays.

## Admin → Notifications

A new Admin section, `notifications`: on the phone its chip sits between Connected shops and
Listing defaults; on the desktop it is the first Settings item. Its title is
**Notifications** with the lede "A notification when an order or follow-up needs you, and the
count on the Listings icon. Each device turns them on for itself."

What the top of the section shows depends on the device. *<device>* is what the user agent
says this device is (`deviceName()` in `push/support.ts`): iPhone, iPad, Mac, PC, Chromebook,
Android phone, or "device". It is also the name the server keeps for a device turned on here.
The installed app counts as the Home Screen app wherever it runs, including Chrome's
installed app on a Mac or PC.

| Device | Shows |
|---|---|
| Home Screen app, not subscribed, permission not denied | **Off on this <device>** (bell-slash icon) and **Turn on notifications** (primary) |
| Home Screen app, subscribed | **On for this <device>** (ringing bell) with **Send a test** (secondary) and **Turn off on this <device>** (ghost). On a Mac, a hint above them: "Nothing showing up? Turn on Google Chrome in System Settings → Notifications, and check Focus is off." ("Listings" in place of Google Chrome outside Chrome) |
| Home Screen app on an iPhone or iPad, permission denied | The `adm-warn` "Notifications are blocked for Listings on this <device>, and only Settings can allow them now.", the three Settings steps and **Check again** (primary) |
| Installed app elsewhere, permission denied | The `adm-warn` "Notifications are blocked for Listings in this browser, and only its settings can allow them now.", three steps through the browser's site settings and **Check again** (primary) |
| Safari on the iPhone, not added to the Home Screen | "Add Listings to your Home Screen to get notifications: Share → Add to Home Screen, then open it from there." No buttons |
| A desktop browser tab, or any browser without push | "Notifications go to the installed Listings app. Install it from your browser (the install icon in Chrome's address bar), or add it to an iPhone's Home Screen, then turn them on from there." No buttons |

The rest of the section shows on every device:

- **Notify me about**: four switch rows, each a label and a hint, the switch on the right:
  - *Orders that need you*: "A question, a photo to check, a proof to send, a Printify problem.
    One notification when several arrive at once."
  - *Follow-ups due*: "A shipped note, delivered check-in or review request ready to send."
  - *Shop alerts*: "Etsy sync failing, buyer messages not reaching the app, Etsy sign-in
    ending, backups failing. Once each, then in the roll-up until fixed."
  - *Morning roll-up*: "What's still waiting, once a day. Skipped when nothing is."
- **Roll-up time**: a time input (`type="time"`, 15-minute steps), hint "Every day". Disabled
  while *Morning roll-up* is off.
- A muted hint under them: "The badge counts every order that needs you, even kinds switched
  off here. Use Focus on each device for quiet hours."
- **Devices**: one row per subscribed device, newest first: its name ("iPhone", "Mac"), "Turned on
  <date>", and "last reached <date>" once a push has succeeded. The device you're on says
  **This <device>** and has no Remove (use **Turn off on this <device>**). Others have **Remove**
  (secondary, small). With no devices: "No device has notifications on yet."

Switches and the time save like other Admin settings: a switch saves when flipped, the time
when the field is left, through the Admin save toast. While the workspace is locked (a backup
or restore), they are disabled like the rest of Admin.

### Actions

- **Send a test** sends one push to this device only: title "Notifications are on", body
  "Orders that need you: 4" (the current count, or "Nothing needs you right now"), opening
  Orders. It sets the badge like any push. The button shows "Sent" for 3 seconds; if Apple
  refuses the push, an `adm-warn` line gives the reason.
- **Turn off on this <device>** unsubscribes (`subscription.unsubscribe()`), tells the server to
  forget this device, clears the badge (`navigator.clearAppBadge()`) and shows the off state.
  It doesn't ask to confirm: turning on again is one tap.
- **Remove** on another device asks to confirm in the app's confirm dialog ("Stop
  notifications on this <its name>? It can turn them on again from its Listings app."). It
  removes that device on the server; that phone stops receiving pushes and keeps its old badge
  until the app is opened there.
- **Sample notifications** (buyer simulator only): a folded section under **Send a test**
  with a button per kind: one for every needs-you reason (each led by its title's emoji, such
  as "✅ Printify approval" or "📩 Shipped note"), then several orders, the morning roll-up, a
  shop alert and the test. Each sends one made-up push of that
  kind to this device alone (`POST /api/push/devices/{id}/sample/{kind}`, 404 off the
  simulator), in the real wording; the button shows "Sent" for 3 seconds.
- **Check again** re-reads `Notification.permission`. If it is now `granted`, it runs Turning
  on from step 2. If still `denied`, the steps stay.

## The badge in the app

While the app is open on a subscribed iPhone it keeps the badge equal to the needs-you count:

- on start, and whenever the shell's needs-you count changes (the shell already loads the
  orders list for its nav count; the refresh signal reloads it on coming back to the front and
  on a pull down);
- `navigator.setAppBadge(count)`, or `navigator.clearAppBadge()` at 0; both are skipped where
  unsupported, and never called on the desktop.

## Where a push opens

A push's tap opens a path in the app. The service worker focuses the open app and navigates it,
or opens the app at that path.

| Push | Opens |
|---|---|
| One order | `/orders/<receipt>` |
| Summary, roll-up, test | `/orders` on the Needs you filter |
| Etsy sync failing | `/orders` (its intake alert has **Sync now**) |
| Buyer messages not captured | Where the capture alert shows (technical design, *Alerts*) |
| Etsy sign-in ending | `/admin?section=connected`, which shows the warning below |
| Backup failed or stale | `/admin?section=backup` |

## The Etsy sign-in warning

Admin → Connected shops gains a warning while the Etsy refresh token ends within 14 days, the
`adm-warn` above the shops table: "Your Etsy sign-in ends on <date>, in <n> days. Orders stop
syncing after that. Sign in again on the computer with `etsy-listings auth`." The Etsy row's
sub-line says "Sign-in ends <date>". On phone Admin, the Connected shops chip shows the warning
dot while it lasts. The fix is a terminal command, so the phone can only say what to do.

## Phone and desktop

Every state above works in the phone shell (the frames) and on the desktop Admin page. The
section uses the existing Admin panel (`b-panel`) and phone Admin styles; phone-only CSS goes in
`src/phone/admin.css` under the phone query (see `src/ui/AGENTS.md`).

## Open questions

None. The decisions are in the spec; the board's `_brief.md` lists them in short.
