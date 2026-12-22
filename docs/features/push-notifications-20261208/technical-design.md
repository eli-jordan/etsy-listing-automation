# Push notifications technical design

Status: written 2026-12-08 against `main` at d2ad725f. The [spec](spec.md) owns what the feature
does and the [interactions document](interactions.md) owns the screens; this document owns how
it is built. ADR-0072 records the main choice: the PC sends Declarative Web Push to Apple with
VAPID, and one timed job decides what to send by comparing what needs the seller now with what
it last pushed.

## What the proof of concept showed

`src/ui/prototypes/push-badge/` (throwaway, 2026-12-08), served to the seller's iPhone as a Home
Screen app:

- `pywebpush` with a VAPID key reached the iPhone, and a tap opened the order.
- The payload is Declarative Web Push: `{"web_push": 8030, "notification": {"title", "body",
  "navigate", "app_badge"}}`. Safari shows it and sets the badge without running the service
  worker (iOS 18.4+). A service worker that shows its own notification replaces Safari's, and
  the badge with it, so on WebKit the worker must leave declarative pushes alone. With that, the
  badge appeared on the seller's second try.
- iOS web push needs a Home Screen app on a trusted HTTPS origin. A notification has a title,
  body, tap URL, badge and sound; no images, no action buttons. Manifest shortcuts are ignored.
- A changing origin is a new app each time, so the live setup is Tailscale Serve's fixed
  `https://<machine>.<tailnet>.ts.net`.

## Shape

```mermaid
flowchart LR
  subgraph PC[The PC: etsy-listings server]
    J[push job, every minute] --> N[Notifier.check]
    N -->|reads| R[receipts.listed]
    N -->|reads| A[open_alerts]
    N -->|reads/writes| S[.state/push/notified.json]
    N -->|reads| D[.state/push/devices.json]
    N --> P[WebPushSender]
    API[/api/push/*/] --> D
  end
  P -->|VAPID, HTTPS| APNS[Apple web push service]
  APNS --> PH[iPhone: Safari shows it, sets the badge]
  PH -->|tap| APP[Home Screen app: /orders/...]
  APP -->|subscribe, look up, test| API
```

There is no event bus for orders (every write ends in `OrderStore.save`, and live updates are a
per-order SSE stream that polls). Rather than add one, a timed job runs every minute, reads what
needs the seller, and compares it with what it has already pushed. That also catches changes the
clock makes on its own (a check-in becoming due), changes made while the server was down, and
changes made on the desktop. The cost is up to a minute's delay and one `receipts.listed()` a
minute, which loads every order record; that is fine at this shop's size.

## Server

A new package, `src/etsy_listings/core/push/`.

### Keys

`keys.py`. A VAPID P-256 key pair, made on first use and kept in `.state/push/vapid.json`
(`write_json_atomic`; `.state/` holds app records per ADR-0071, and the backup includes it). The
public key goes to the browser as base64url of the uncompressed point (the POC's `serve.py`
shows the conversion). Losing the key orphans every subscription: devices then show as off and
turn on again with one tap.

### Devices

`devices.py`. `DeviceStore` over `.state/push/devices.json`, a list of:

| Field | |
|---|---|
| `id` | Random hex, 12 characters |
| `endpoint`, `keys.p256dh`, `keys.auth` | From `PushSubscription.toJSON()` |
| `name` | "iPhone" (from the user agent at subscribe time; "Device" otherwise) |
| `origin` | The HTTPS origin the subscription was made on; without its port, the VAPID `sub` claim (py_vapid refuses a port) |
| `created_at`, `last_reached_at` | UTC; `last_reached_at` set on each 201 from Apple |

The endpoint is a secret capability URL: never log it whole (log the host and the device id).
`add` replaces a device with the same endpoint rather than duplicating it. `remove(id)` deletes.
A 404 or 410 from the push service removes the device (the app was deleted from the Home
Screen, or the subscription expired).

### Sending

`sender.py`:

- `Push`: `title`, `body`, `path` (an app path such as `/orders/4270000101`), `badge` (int).
- `PushSender` protocol: `send(device, push) -> Delivery` with `ok`, `status`, `gone` and a short
  `reason`.
- `WebPushSender`: `pywebpush.webpush` with the device's subscription, the VAPID private key, a
  fresh claims dict per send (`{"sub": "https://<origin host>"}`, no port; pywebpush mutates it), `ttl` 12 hours,
  `Urgency: high`, a 15-second timeout. The payload is the declarative JSON:
  `{"web_push": 8030, "notification": {"title", "body", "navigate": origin + path,
  "app_badge": str(badge), "tag"}, "extras": {"icon", "actions", "url"}}`. `tag` (when set)
  lets a newer push replace the one showing on both platforms. `extras` sits outside the
  `notification` Safari validates and only the service worker reads it: the order's Etsy
  listing image as the icon and, for a push with a button, one `{"action": "go", "title"}`
  with the `url` it opens. A push with nothing in them has no `extras`. Network errors return `ok=False` and never raise into the job.
- `RecordingSender`: the test fake; keeps every `(device, push)` and can be told to answer 410.
- `NoSender`: sends nothing. The simulator's app is built with it (`etsy-listings simulator`
  and any other non-live hosting path), so a simulator never reaches a phone unless asked. Its
  workspace copy leaves out `.state/` except batches and proposals, so it has its own VAPID key
  and no devices. `etsy-listings simulator --push` opts in to `WebPushSender`, for testing on
  the phone: the phone subscribes again from the simulator's own HTTPS port.

`create_app` takes the sender as a dependency next to `timed_jobs`; `hosting.serve` passes
`WebPushSender`.

New dependency: `pywebpush>=2,<3` (it brings `py-vapid`, `http-ece` and `cryptography`). Add the
mypy `ignore_missing_imports` override for `pywebpush.*` and `py_vapid.*`.

### What needs the seller

`needs.py`. `needs_you(workspace, now) -> list[Need]`, built from `receipts.listed()` (the
same rows the Orders list groups) filtered to the needs-you group:

| Field | From |
|---|---|
| `receipt` | the receipt |
| `first_name` | the buyer's first name, or none |
| `item` | the first item's listing title, shortened to 40 characters |
| `reason` | the custom status, or the follow-up state, or `asking` |
| `kind` | `follow_ups` for a due follow-up message (shipped, delivered, review request); `orders` for everything else |

Use the presentation code's existing grouping (`core/orders/presentation.py` `_NEEDS_YOU`,
`core/follow_ups/progress.py` `_PLACES`, `Receipt.asking`) rather than a second list of
statuses. If a helper is needed, extract it from `order_list.py` so the Orders list and the
notifier can't drift apart.

### Wording

`wording.py`. One row per reason. `{name}` is the first name or "A buyer", `{whose}` its
possessive ("Sarah's", "James'", "A buyer's"); `{object}` and `{owner}` the same mid-sentence
("a buyer", "a buyer's"). The title leads with an emoji for the kind of action and says what to
do, as the order's Next card does. Check each against the Orders list's status label in
`presentation.py` and keep the two consistent.

| Reason | Title | Summary noun |
|---|---|---|
| `ship_by_risk` | ⏰ {whose} order may ship late | late order |
| `question` | 💬 Answer {owner} question | question |
| `needs_photo` | 📸 Ask {object} for a new photo | photo |
| `awaiting_review` | 🎨 Pick the design for {owner} proof | designs |
| `proof_ready` | 🎨 Pick the design for {owner} proof | proof |
| `awaiting_seller` | 💬 {whose} order is waiting on you | order |
| `extra_revision_requested` | ✏️ {name} asked for an extra revision | change request |
| `on_hold_in_printify` | 🖨️ Approve {owner} order in Printify | Printify hold |
| `blocked` | ⛔ {whose} order is blocked | blocked order |
| `printify_approval` | 🖨️ Approve {owner} order in Printify | Printify approval |
| `reply_to_read` | 🙂 Is {object} happy? | reply |
| `asking` | ❓ A message to {object} needs a look | message |
| due `shipped` | 📦 Send {object} the shipped note | shipped note |
| due `delivered` | 👋 Check in with {object} | check-in |
| due `review-request` | ⭐ Ask {object} for a review | review request |

Pronouns are unknown, so no push says "her" or "his".

A push about one order reads like its order card: the body's first line is "{item} · {colour ·
size}", the second the Orders list's status label behind a dot for its tone (🟠 accent, 🟡
warn, 🔴 error, 🟢 ok, ⚪ neutral, 🔵 busy) then "Ship by {day}" while the order waits to
ship. A late order's first line is why ("Printify expects to ship it on 26 Dec"), the second
"{item} · {status}". `Need` carries `variant`, `ship_by`, `image` (the first item's listing
image from the follow-ups sync's `listing_images`), `status` and `tone` (`ReceiptShown.label`
and `.tone`) for it. Tags: `order-{receipt}`, `needs-you` (summary), `rollup`, `alert-{id}`,
`test`.

Buttons, on Chrome only, and only where a click can skip the app:

- **Approve in Printify** for `printify_approval` and `on_hold_in_printify`, opening
  `Need.printify_url`: the Next card's Printify link (a custom order's card primary, or the
  follow-up progress action). No link, no button.
- **Send on Etsy** for a due `shipped`, `delivered` or `review-request`, opening
  `Need.etsy_send` on Etsy as the app's **Send on Etsy** does (`etsyHandOff.ts`):
  `/messages/{conversation}#studio-assist={message}&order_id={receipt}`, or before there is a
  conversation `/your/orders/sold?order_id={receipt}#studio-assist={message}`. The Etsy root
  is `ETSY_URL`, or a simulator's own address (the notifier takes `etsy_url`).

- **Summary** (more than one new order): title "📋 {n} orders need you"; body one sentence,
  "{whose} {noun}" for at most four, joined with commas and "and", then "and {k} more".
- **Roll-up**: title "☀️ {n} order(s) need(s) you"; body "Oldest: {name}'s {noun}, since {when}"
  (`when` = "today", "yesterday", or the weekday within a week, else "Dec 2"), then
  a line "Also: {alert line}" per open alert. With no orders, the first alert's title behind
  "⚠️ " and the rest as "Also:" lines.
- **Alert**: "⚠️ {alert title}" / the alert's line.
- **Test**: "✅ Notifications are on" / "Orders that need you: {n}" or "Nothing needs you right
  now".

### Alerts

`alerts.py`. `open_alerts(...) -> list[Alert]`, each with a stable `id`, `title`, `line` (for
the roll-up) and `path`:

| id | Condition (existing code) | Title | Roll-up line | Path |
|---|---|---|---|---|
| `etsy_sync` | `orders/intake.py` `intake_alert()` is set | Etsy orders aren't syncing | Etsy orders aren't syncing | `/orders` |
| `messages` | `core/browser_extension.py` `capture_alert()` is set | Buyer messages aren't reaching the app | Buyer messages aren't reaching the app | `/orders` (where `OrdersPage` shows `extension_alert`) |
| `etsy_sign_in` | `credentials.credential_status` reports `renewal_due` (within `RENEW_WARNING`, 14 days) | Etsy sign-in ends in {n} days | Etsy sign-in ends in {n} days | `/admin?section=connected` |
| `backup` | `BackupCoordinator.overview()` has a warning (`backup_overview._warnings`: stale or failed) | Backups need attention | Backups need attention | `/admin?section=backup` |

The id doesn't carry the day count, so "ends in 12 days" pushing once doesn't push again at 11.
The notifier gets the backup overview through a callable from `create_app` (the coordinator is
an app service), so `alerts.py` stays a pure function of its inputs.

The Etsy sign-in warning is not exposed today (only the CLI reads it). Expose the refresh
token's end date on the connections API's Etsy row (`renewal_due_at` or similar, from
`TokenSummary`), and show it in Connected shops (interactions, *The Etsy sign-in warning*).

### The notifier

`notifier.py`. `Notifier(workspace, devices, sender, settings, alerts, clock).check()`:

1. Read the needs-you list, the open alerts and the state file `.state/push/notified.json`:
   `{"orders": {receipt: {"reason", "since"}}, "alerts": [id], "rollup_sent_on": "YYYY-MM-DD"}`.
2. **No state file yet**: write the current state and stop. Turning the feature on never
   announces everything already waiting.
3. **No devices**: write the current state and stop. Only changes after the first device turns
   on push.
4. `new` = needs-you receipts not in the state (or in it with a different `kind`, so an order
   moving from a custom decision to a follow-up pushes). Drop the ones whose kind is switched
   off; they still go into the state.
5. One new → its own push; several → one summary. Path `/orders/{receipt}` or
   `/orders?group=needs_you` (match the Orders page's filter parameter).
6. Each alert open now and not in the state pushes once, when *Shop alerts* is on.
7. **Roll-up**: when *Morning roll-up* is on, the local time (`now.astimezone()`) is at or past
   the roll-up time, `rollup_sent_on` isn't today, and there is something to say (unmuted orders,
   or open alerts with *Shop alerts* on): send it and set `rollup_sent_on`. A roll-up that comes
   due in the same check as other pushes goes after them.
8. Every push carries `badge` = all needs-you orders, muted kinds included.
9. Write the new state: receipts no longer in Needs you are dropped (so re-entry pushes again),
   `since` is kept for receipts still there, alerts are the open set.

Sends go to every device; a 404/410 removes that device, any other failure is logged. The state
is written even when a send fails: a missed push is not retried, the roll-up reminds.

Catch-up needs nothing extra: the scheduler runs a job at start when its interval passed
(`scheduler.py`), so the first check after a restart compares against the state written before
the stop. A roll-up missed earlier today goes out then; one from a previous day never does,
because the check only compares against today.

### The job

`core/application/push_jobs.py` makes `TimedJob("push", every=1 minute, run=notifier.check)`.
`create_app` adds it to the host's timed jobs when the host passes both `timed_jobs` and a
`push_sender` (`hosting.serve`, and the simulator with `NoSender` unless `--push`), so the job
shares the app's `DeviceStore` and its lock with the push API. It runs through the job gate like
the others, so a backup or restore pauses it.

### Settings

A `notifications` section in `Settings` (`core/config/settings.py`):

```yaml
notifications:
  orders: true
  follow_ups: true
  alerts: true
  rollup: true
  rollup_time: "10:00"   # HH:MM, 24-hour, the PC's local time
```

Add it to `EDITABLE_KEYS` and `_SECTIONS` in `core/application/workspace_settings.py`, the
response in `server/api/workspace_settings.py` and its patch key map, then export OpenAPI and
regenerate the client.

### API

`server/api/push.py`, added to `API_ROUTERS`:

| Method and path | Does |
|---|---|
| `GET /api/push` | `{public_key, devices: [{id, name, created_at, last_reached_at}]}`; never the endpoints |
| `POST /api/push/devices` | Body: the subscription JSON and `name`. Adds (or replaces by endpoint) and returns the device. Refuses an `http:` origin with 400 |
| `POST /api/push/devices/lookup` | Body: `{endpoint}`. Returns the device or 404. The app calls it at start to know whether this browser's subscription is still registered |
| `DELETE /api/push/devices/{id}` | Removes it; 404 if unknown |
| `POST /api/push/devices/{id}/test` | Sends the test push to that device; returns the delivery |

The origin is the request's `Origin` header (behind Tailscale Serve, the `ts.net` address).

## The app

### Service worker

`src/ui/public/sw.js`, served at `/sw.js` by `_serve_frontend`'s root files (built with the
Home Screen app work). Serve it with `Cache-Control: no-cache` so an update reaches the phone.
Registered once from `main.tsx` when `serviceWorker` is in `navigator` and the context is
secure. It does three things, from the POC's `sw.js`:

- `push`: on WebKit, a declarative payload is left to Safari (don't call `showNotification`).
  Elsewhere, show it with the payload's `tag` (and `renotify`, so a replacement still alerts),
  `extras.icon` (else the app icon) and `extras.actions`, keep `extras.url` in the
  notification's data, and set the badge. No `via` flag: the live app always uses Safari's path.
- `notificationclick`: the button (`action == "go"`) opens `extras.url` in a new window
  (Printify, or Etsy). Anything else (the notification itself; non-WebKit, and WebKit's
  declarative tap when the app is already open) focuses an open window and
  `postMessage({ open: path })`, or `openWindow(path)`.
- `install`/`activate`: `skipWaiting` and `clients.claim`.

The app starts listening for `{ open }` messages in `main.tsx`, before the first render, and the
shell calls react-router's `navigate`. A tap that launches or wakes the app posts as the page
loads, before the shell mounts, and the browser drops a message nobody is listening for; the
early listener holds that path until the shell mounts.

### Push module

`src/ui/src/push/`:

- `support.ts`: `pushState()` returns `unsupported` (no `PushManager` or service worker),
  `browser` (iPhone Safari outside the Home Screen app), `denied`, `off` or `on`. Home Screen
  app = `matchMedia("(display-mode: standalone)")` or `navigator.standalone`.
- `usePush.ts`: state, this device's id (from `lookup` at start), `turnOn()` (permission inside
  the tap, subscribe, `POST /api/push/devices`), `turnOff()`, `test()`, `remove(id)`. A
  subscription the server doesn't know is unsubscribed locally and reads as `off`.
- `useAppBadge.ts`: in `AppShell`, when `pushState()` is `on`, sets the badge from the shell's
  needs-you count (`useOrderList({ page: false })`, which the refresh signal reloads);
  `clearAppBadge()` at 0.

### Screens

- `pages/admin/NotificationsSection.tsx`: the section in every state (interactions,
  *Admin → Notifications*). Add `notifications` to `SECTIONS` and `SECTION_LABELS` in
  `adminSections.ts` after `connected`; it is a settings section (`isSettings`), saved through
  `useWorkspaceSettings`.
- `pages/dashboard/TurnOnCard.tsx` (or beside `DashboardPage`): the one-time card.
- Connected shops: the sign-in warning and the chip's warning dot.

Copy the mockup's `.pn-*` styles into the section's stylesheet using the app's tokens; phone
overrides go in `src/phone/admin.css`.

## Going live

The live server listens on `0.0.0.0:8000` (Servy service `etsy-listings-server`). Tailscale
Serve publishes it to the tailnet: `tailscale serve --bg 8000` gives
`https://<machine>.<tailnet>.ts.net`. That is tailnet-only; Funnel stays off, so nothing is
reachable from the internet. The seller adds the Home Screen app from that address in Safari.

A guide, `docs/guides/iphone-notifications.md`, covers: Tailscale on the PC and the iPhone,
`tailscale serve`, adding the app to the Home Screen, turning notifications on, and what to
check when nothing arrives (Settings → Notifications → Listings → Allow and Badges; Focus; the
PC asleep).

## Testing

- **Notifier**: a fixed clock, a `RecordingSender`, a workspace with fixture orders. Cases: no
  state file (seeds, sends nothing); no devices; one new order; several → one summary; re-entry;
  an order staying in Needs you; a kind switched off (no push, still recorded, still in the
  badge); an order moving from a custom reason to a follow-up; each alert once, again after it
  clears; the roll-up before, at and after its time, skipped with nothing waiting, once a day,
  missed yesterday not sent, muted kinds left out; a 410 removing a device; a send error not
  stopping the state write.
- **Wording**: one test per reason, a missing first name, the summary's "and 2 more".
- **API**: add, replace by endpoint, lookup, delete, test, refusing `http:`, endpoints never
  returned by `GET`.
- **Sender**: the payload shape and claims with `pywebpush.webpush` patched; no network in CI.
- **App**: Vitest with a stubbed `PushManager`, `Notification` and `matchMedia` for each push
  state, turning on and off, the card's conditions, the badge calls; a browser test of the
  Admin section on the desktop (the "Notifications go to iPhones" state, the switches and the
  time saving) and the card hidden outside the Home Screen app.
- **On the iPhone**: a written check the seller runs once (plan, PR 5). Nothing in CI reaches
  Apple.
