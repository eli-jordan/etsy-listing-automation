# ADR-0072: Push to the iPhone from a minute job over Declarative Web Push

Status: accepted. First recorded 2026-12-08 for
[push notifications](../features/push-notifications-20261208/spec.md).

The seller wants their iPhone to say when an order starts needing them, and the Home Screen
icon to count those orders. The app runs on the seller's PC, and the phone reaches it as a Home
Screen web app through Tailscale Serve.

**Decision.** The server sends Web Push itself, signed with its own VAPID key (`pywebpush`), as
Declarative Web Push: `{"web_push": 8030, "notification": {...}}` with `navigate` and
`app_badge`. On iOS 18.4+ Safari shows these and sets the badge without the service worker,
which leaves WebKit's declarative pushes alone. A proof of concept on the seller's phone showed
both working (2026-12-08).

What to send is decided by one timed job, every minute: it reads which orders need the seller
and which alerts are open, compares them with what it pushed last (`.state/push/notified.json`),
and pushes what's new. One state file, written after every check, gives re-entry, summaries,
catch-up after downtime, and the daily roll-up without hooking every place an order changes.

**Considered.**

- *Hooks at each change point* (`OrderStore.save`, the follow-ups sync, intake). Orders change
  in many places, some only by the clock passing (a check-in falling due), and nothing ties a
  change to "joined Needs you". A diff of the needs-you set sees every cause, including changes
  made while the server was down. The price is up to a minute's delay.
- *A hosted push service* (Firebase, OneSignal). It would add an account, a third party seeing
  buyer first names, and a dependency for a single-seller app, and it still couldn't push while
  the PC is off unless the app moved too.
- *A cloud relay so pushes go out while the PC is off.* The seller accepted that nothing is sent
  while the PC is off; the first check after start catches up.
- *The service worker shows every notification.* On iOS that replaced Safari's declarative copy
  and the badge with it; the badge never showed in the POC until the worker stopped doing that.

**Consequences.** Push only works from an HTTPS origin the phone trusts, so the live app needs
Tailscale Serve. The simulator's copy leaves out `.state/` except batches and proposals
(ADR-0071), so it has its own VAPID key and devices. It still gets a sender that does nothing
unless started with `--push`; with it, a phone subscribes again from the simulator's own HTTPS
port. Losing `.state/push/vapid.json` orphans every subscription, and each phone turns on again
with one tap.
