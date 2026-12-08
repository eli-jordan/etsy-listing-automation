Clickable phone mockup of the agreed push notifications and Home Screen badge (design settled with the seller 2026-12-08; not built).

## What was agreed

- **Badge** = orders that need you (the Orders "Needs you" count), muted kinds included. Updated by every push and whenever the app opens.
- **Pushes**: an order starting to need you (again on re-entry), a follow-up due, and four shop alerts (Etsy sync failing 3 times, buyer messages not captured, Etsy sign-in ending within 14 days, backup failed or stale). Alerts push once, then repeat in the roll-up until fixed; no "fixed" push.
- **Several at once** → one summary push. **Morning roll-up** at 10:00 (changeable in Admin), skipped when nothing waits: the count, the oldest, open alerts.
- **Wording**: buyer first name + what. Never message text.
- **Taps**: one order → that order; a summary or roll-up → Orders; an alert → what fixes it.
- **No quiet hours**: iOS Focus covers nights. iPhone only, live origin. A server restart sends one catch-up summary.
- **Admin → Notifications**: turn on for this iPhone, send a test, four switches, the roll-up time, devices with Remove. A muted kind neither pushes nor shows in the roll-up.
- **One-time Dashboard card**, only in the Home Screen app.
