# Push notifications: the iPhone check

Nothing in CI reaches Apple (plan, P4), so the seller runs these steps once on the real iPhone,
with the orchestrator, after the stack is deployed to the live app. The
[guide](../../guides/iphone-notifications.md) has the setup in detail. Record each step in the
table at the end. A failed step goes back to the PR that owns it (plan, *Delivery sequence*).

`<machine>.<tailnet>` stands for the PC's Tailscale name; don't write the real one here.

## Steps

1. **Home Screen app.** On the PC, `tailscale serve --bg 8000`. On the iPhone, with Tailscale
   on, open `https://<machine>.<tailnet>.ts.net` in Safari, tap Share → **Add to Home Screen**,
   and open Listings from the Home Screen.
   Pass: the app opens full screen from its icon, on the `ts.net` address.
2. **Turn on and test.** On the Dashboard card, tap **Turn on notifications**, then **Allow**.
   The app opens Admin → Notifications, **On for this iPhone**. Tap **Send a test**.
   Pass: "Notifications are on" arrives, its body gives the needs-you count, and the Listings
   icon's badge shows that count. This iPhone is in the device list.
3. **A real push.** Wait for the next real order or follow-up that joins Needs you. Or use the
   buyer simulator: `etsy-listings simulator --push --port 8100` and
   `tailscale serve --bg --https=8443 8100`, add `https://<machine>.<tailnet>.ts.net:8443` to
   the Home Screen as a second app, turn notifications on there, then buy a stock (not custom)
   listing as a fake buyer in the simulator. The purchase makes a Printify order on hold and
   runs the follow-ups sync at once, so the order joins Needs you awaiting Printify approval:
   "<name>'s order needs Printify approval".
   Pass: one push, within about a minute, worded as in the technical design (*Wording*); a tap
   opens that order.
4. **The roll-up.** In Admin → Notifications, set **Roll-up time** two minutes ahead, with at
   least one order in Needs you.
   Pass: one roll-up arrives at that time ("N orders need you", "Oldest: ..."), and no second
   one after it.
   The roll-up goes once a day, and the first check after the roll-up time marks the day done
   even when nothing was sent (no device yet, nothing waiting). Moving the time later on the
   same day sends nothing. So run this step before the day's roll-up time has passed (10:00 by
   default), on the live app or the simulator alike. Later in the day, only the simulator can
   be reset: set the time a few minutes ahead in its Admin first, stop it, set `rollup_sent_on` to yesterday's date in its workspace's
   `.state/push/notified.json`, and start it again. Never edit the live workspace's copy.
5. **Turn off.** Tap **Turn off on this iPhone**.
   Pass: the badge clears, the section shows **Off on this iPhone**, the device leaves the
   list, and nothing more arrives (check after the next order joins Needs you or the next
   roll-up). Turn notifications on again afterwards to keep them.

## Results

| Step | Date | Result | Notes |
|---|---|---|---|
| 1. Home Screen app | 2026-12-08 | Pass | On the simulator's `:8443` copy |
| 2. Turn on and test | 2026-12-08 | Pass | The first test failed: py_vapid refused a `sub` claim with a port. Fixed in #355 (`sub` is the origin's host alone), then passed |
| 3–5 | 2026-12-08 | Pass | The seller reported the rest works on the `:8443` copy; no step-by-step notes |

On the live app, step 1 (the Home Screen app on the plain `ts.net` address) and turning on
again are still to do after the deploy: the simulator's copy has its own key and devices.
