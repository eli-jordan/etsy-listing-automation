# Push notifications and the Home Screen badge

Status: agreed with the seller 2026-12-08, built and merged the same day (PRs #354-#359). The app tells the seller's iPhone when an
order starts needing them, and the Listings icon on the Home Screen shows how many orders do.
The [interactions document](interactions.md) owns the screens, the
[technical design](technical-design.md) owns how it is built, and the [plan](plan.md) owns the
delivery order.

Design: the marver board *Push notifications and badge*
(`src/ui/design/scenes/push-notifications/`). Its brief (`_brief.md`) holds the same decisions
in short.

## Why

The seller runs the shop from the PC and checks orders on the phone. Today the phone shows
nothing until the app is opened, so a buyer's question or a proof waiting to be sent can sit
for hours. A proof of concept on 2026-12-08 showed that iPhone web push works for this app and
that the badge appears (it worked on the seller's second try; the technical design sums up the
proof of concept).

## Where it works

- **iPhone only**, in the Home Screen app (the *Listings* icon added from Safari). iOS allows
  web push only for a Home Screen web app on a trusted HTTPS address, iOS 16.4 or later.
  Declarative Web Push, which shows the notification and sets the badge without the service
  worker, needs iOS 18.4.
- **The live app only**, reached through Tailscale Serve (the machine's `ts.net` address). The
  plain `http://` LAN address and the desktop browser never subscribe.
- **The simulator sends no push** unless it is started with `--push`, for testing on the phone
  from a simulator workspace.
- Pushes come from the PC. While the PC is off or asleep, or the server is down, nothing is
  sent and Apple queues nothing. When the server starts again it catches up (see
  [Catch-up](#catch-up)).

## The badge

The badge on the Listings icon is the number of orders that need the seller: the same orders as
the **Needs you** group on Orders. It counts every kind, including kinds whose pushes are
switched off.

iOS lets a web app change its badge only while showing a notification or while the app is open.
So the badge changes:

- with every push, which carries the count at the moment it was sent;
- whenever the app is open and the needs-you count changes (on opening, on coming back to the
  front, on a pull down, on a live update).

Dealing with an order on the desktop does not change the phone's badge until the next push or
until the app is opened. The seller accepted this lag. No push is sent when the count drops.

## What pushes

There are four kinds, and each can be switched off in Admin.

| Kind | Pushes when | Opens |
|---|---|---|
| **Orders that need you** | An order joins Needs you for any reason other than a follow-up message: a custom order's decision (question, photo to check, proof to send, extra revision, blocked, on hold in Printify, awaiting the seller), a regular order awaiting Printify approval, a ship-by date at risk, or a buyer reply the app couldn't read | That order |
| **Follow-ups due** | A shipped note, delivered check-in or review request becomes due | That order |
| **Shop alerts** | One of four problems starts (below) | What fixes it |
| **Morning roll-up** | Once a day at the roll-up time, if anything is waiting | Orders, on Needs you |

Nothing else pushes: no new sale, no proof approval, no review, no shipped or delivered news.

**Re-entry pushes again.** An order that leaves Needs you and later joins it again pushes again.
An order that stays in Needs you does not push again; the roll-up reminds. A ship-by date at risk
is the exception: it pushes even when the order already needed the seller for something else.

**Several at once make one push.** When more than one order joins Needs you in the same check
(an hourly sync often brings several), they arrive as one summary push: "3 orders need you",
naming the buyers and what each needs, and opening Orders. One order alone gets its own push.

**Wording: the buyer's first name and what.** A push never carries a buyer's message, their
surname, an address or a price, and never guesses a pronoun. The lock screen and Notification Centre are visible to anyone
holding the phone.

| Reason | Title | Body |
|---|---|---|
| Buyer asked a question | 💬 Answer Sarah's question | Western Pet Portrait Tee · Ivory · L |
| Photo needed | 📸 Ask Mei for a new photo | Western Pet Portrait Tee · Ivory · L |
| Proof ready to send | 🎨 Pick the design for Priya's proof | Metal Pet Portrait Tee · Black · M |
| A message the seller approved failed for good | ❗ A message to Sarah didn't send | Western Pet Portrait Tee · Ivory · L |
| Printify approval | ✅ Approve Alex's order in Printify | Hiking Club Tee · Sand · XL |
| Ship-by date at risk | ⏰ Sarah's order may ship late | ⚠️ 3 days late · Printify expects to ship it on 26 Dec<br>Western Pet Portrait Tee · Ivory · L |
| Follow-up due | 📩 Send Tom the shipped note | Hiking Club Tee · Sand · XL |
| Several | 📋 3 orders need you | Tom's shipped note, Priya's proof and Mei's photo |

A push about one order reads like its order card (amended 2026-12-22): the title leads with an
emoji for the kind of action and says what to do; then the item with its colour and size. Only
the push about a ship-by date at risk names the date: how many days late the order will ship
("⚠️ 3 days late"), from the days already gone by or Printify's later estimate, and why; before
either is past the date, "⚠️ Ship by 23 Dec". A newer push about the same order, alert, summary or roll-up replaces the
one still showing instead of stacking.

The emoji names the kind of action: ✅ approve in Printify, 📩 send a templated message
(shipped note, check-in, review request), 💬 answer a question, 📸 ask for a photo, 🎨 pick a
design, ⏰ a ship-by date at risk, ⛔ blocked.

**On a computer (Chrome's installed app)** the notification also shows the order's listing
picture beside the text. No push has a button: a click opens the order (or Orders, or what
fixes an alert). Chrome on a Mac always adds its own Settings action, and macOS folds two
actions behind a **More** menu, so a button would never show on the banner itself. Safari
draws the iPhone's notifications itself from the title and body, so the iPhone gets no
picture.

The full wording table, one row per needs-you reason, is in the technical design
(*Wording*). A buyer without a first name on record is "A buyer".

### Shop alerts

Four problems that quietly stop the shop working push an alert:

| Alert | Starts when | Push | Opens |
|---|---|---|---|
| Etsy sync failing | The order intake has failed 3 times in a row (today's intake alert) | "Etsy orders aren't syncing" | Orders, where **Sync now** is |
| Buyer messages not captured | The Etsy inbox hasn't been read for longer than the extension's capture alert allows | "Buyer messages aren't reaching the app" | Where the capture alert shows today |
| Etsy sign-in ending | The Etsy refresh token ends within 14 days | "Etsy sign-in ends in 12 days" | Admin → Connected shops |
| Backup needs attention | Admin shows a backup warning: the last backup is stale, a backup failed, the repository is missing, or a copy destination is behind or changed. "Backups are off" is not one | "Backups need attention" | Admin → Backup |

An alert pushes once when it starts. While it lasts, the morning roll-up repeats it. No push
says it was fixed. If it clears and starts again later, it pushes again.

### Morning roll-up

At the roll-up time (10:00 by default, set in Admin, in the PC's time zone) the app sends one
push if any order needs the seller or any alert is open:

- title: the count, "4 orders need you" (or "1 order needs you"; with no orders but an open
  alert, the alert's own title);
- body: the oldest waiting order, "Oldest: Sarah's question, since yesterday", then each open
  alert, "Also: Etsy sign-in ends in 11 days";
- opens Orders on Needs you.

It is skipped on a day when nothing is waiting at the roll-up time, and that day has no roll-up later either: an order that joins afterwards gets only its own push. It leaves out the kinds switched off in Admin:
with *Follow-ups due* off, a due follow-up is neither counted in its title nor named as the
oldest, and with *Shop alerts* off, no alert line appears. The badge still counts every order.

There are no quiet hours. The seller uses iOS Focus for nights.

### Catch-up

When the server starts, it compares what needs the seller now with what it last pushed about:

- orders that joined Needs you while it was down push as one summary (or one push, if one);
- alerts that started while it was down push once each;
- a roll-up missed today goes out at start if it's still the same day and something is
  waiting.

A server that was down for a day does not send yesterday's roll-up.

## Turning it on

Each iPhone turns notifications on for itself, from inside the Home Screen app, because iOS asks
for permission only there and only after a tap.

- **Dashboard card.** In the Home Screen app, while this iPhone isn't subscribed, the Dashboard
  shows one card: "Know when an order needs you", **Turn on notifications** and **Not now**. Not
  now hides it on this iPhone for good. The card never shows in Safari or on the desktop.
- **Admin → Notifications.** A new Admin section. On the iPhone it turns notifications on and
  off for this device and sends a test. On every device it holds the four switches, the roll-up
  time and the device list.

After **Allow**, the app opens Admin → Notifications, now on, so a test can be sent. After
**Don't Allow**, iOS won't ask again; the section explains the Settings steps and **Check
again** picks up the change.

## Settings

Admin → Notifications holds:

| Setting | Default | Notes |
|---|---|---|
| Orders that need you | on | |
| Follow-ups due | on | |
| Shop alerts | on | |
| Morning roll-up | on | |
| Roll-up time | 10:00 | The PC's time zone |

The switches and the time apply to every device. A kind switched off sends no pushes and is
left out of the roll-up; the badge still counts it. The device list shows each subscribed
device, when it was turned on and when a push last reached it, with **Remove**. A device that
Apple reports as gone (the app was deleted from the Home Screen) drops off the list by itself.

## Not in scope

- Desktop browser notifications, Android, email or SMS.
- A cloud relay to push while the PC is off.
- Quiet hours in the app.
- Reminders per order (the roll-up is the only reminder).
- Buttons on a notification (a Mac hides them behind **More**), or pictures on the iPhone.
- A push when the count drops, or a silent badge update (iOS doesn't allow one).
- Long-press shortcuts on the Home Screen icon (iOS ignores manifest shortcuts).
