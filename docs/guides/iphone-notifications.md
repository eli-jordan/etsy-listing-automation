# Notifications on the iPhone

The app can tell your iPhone when an order or follow-up needs you, and show how many do on the
Listings icon. It works only in the Listings app added to the Home Screen from the app's
Tailscale address. See the [push notifications spec](../features/push-notifications-20261208/spec.md)
for what pushes and when.

You need:

- an iPhone on iOS 16.4 or later; the badge needs iOS 18.4 (Settings → General → About);
- Tailscale on the PC and on the iPhone, signed in to the same tailnet;
- the live server running on the PC (the Servy service `etsy-listings-server`, port 8000).

Below, `<machine>` is the PC's name in Tailscale and `<tailnet>` is your tailnet's name. The
Tailscale admin console shows both, and `tailscale status` on the PC shows the machine.

## 1. Publish the app on the tailnet

iOS sends notifications only to a Home Screen app on a trusted HTTPS address. Tailscale Serve
gives the app one that stays the same:

```sh
tailscale serve --bg 8000
tailscale serve status
```

The app is then at `https://<machine>.<tailnet>.ts.net`. Only devices on your tailnet can open
it. Leave Funnel off, so nothing is reachable from the internet. The first time, Tailscale may
ask you to turn on HTTPS certificates for the tailnet; follow the link it prints. `--bg` keeps
serving after the terminal closes and across restarts.

Keep using this one address. A different address is a different app to the iPhone, with its own
notifications to turn on.

## 2. Add Listings to the Home Screen

1. On the iPhone, turn Tailscale on.
2. Open `https://<machine>.<tailnet>.ts.net` in Safari.
3. Tap Share, then **Add to Home Screen**, then **Add**.
4. Open **Listings** from the Home Screen. Notifications can only be turned on from there, not
   from Safari.

## 3. Turn notifications on

1. In the Home Screen app, the Dashboard shows **Know when an order needs you**. Tap **Turn on
   notifications** (or open Admin → Notifications and tap it there).
2. iOS asks to allow notifications. Tap **Allow**.
3. The app opens Admin → Notifications, now **On for this iPhone**. Tap **Send a test**. A
   notification "Notifications are on" arrives, and the icon's badge shows how many orders
   need you.

Admin → Notifications also holds the four switches (orders that need you, follow-ups due, shop
alerts, the morning roll-up), the roll-up time and the list of devices. These apply to every
iPhone, and you can change them from the desktop too. Each iPhone turns notifications on for
itself.

To stop them on one iPhone, tap **Turn off on this iPhone** there. From another device, use
**Remove** on its row in the device list.

If you tapped **Don't Allow**, iOS won't ask again. Open the Settings app, tap Notifications,
then Listings, turn on Allow Notifications and Badges, then tap **Check again** in the app.

## When nothing arrives

- **The iPhone's settings.** Settings → Notifications → Listings: Allow Notifications and
  Badges on.
- **Focus.** A Focus (Sleep, Do Not Disturb) holds notifications back unless Listings is
  allowed in it.
- **The PC.** Pushes come from the PC. While it is asleep or off, or the server is stopped,
  nothing is sent, and Apple queues nothing. When the server starts again it sends what it
  missed: one push for orders that joined Needs you meanwhile, and today's roll-up if it was
  missed. Restart the service with `sc.exe stop etsy-listings-server` then
  `sc.exe start etsy-listings-server`.
- **The device list.** If this iPhone isn't in Admin → Notifications → Devices, it isn't
  subscribed: turn it on again. A device whose Home Screen app was deleted drops off the list
  by itself the next time a push fails to reach it.
- **The address.** The app must be the one added from `https://<machine>.<tailnet>.ts.net`.
  Opened from the plain `http://` LAN address, it can't turn notifications on.
- **The roll-up.** It goes once a day at the roll-up time on the PC's clock, and only when
  something is waiting. Once that time has passed on a day, it doesn't go again that day, even
  if you move the time later or nothing was waiting at the time.

Notifications reach the iPhone through Apple, with Tailscale on or off. Tapping one opens the
app, which needs Tailscale on to load.

## Trying it from the buyer simulator

The buyer simulator (`etsy-listings simulator`) sends no notifications unless it is started
with `--push`. With it, you can try notifications on the iPhone with fake
orders, without touching the live app's devices:

```sh
etsy-listings simulator --push --port 8100
tailscale serve --bg --https=8443 8100
```

The simulator is then at `https://<machine>.<tailnet>.ts.net:8443`. To the iPhone that is a
second app:

1. Open that address in Safari and add it to the Home Screen. Rename it on the Add to Home
   Screen sheet (for example "Listings Sim") so the two icons can be told apart.
2. Open it from the Home Screen and turn notifications on from there, as in step 3.

The simulator's workspace has its own VAPID key, devices and notification state, so this iPhone
shows up only in the simulator's device list. Buy as a fake buyer from the simulator's inbox,
and the notifications for those orders come from the simulator's icon.

When you're done, stop the simulator and stop serving its port:

```sh
tailscale serve --https=8443 off
```

Then delete the simulator's icon from the Home Screen. `tailscale serve reset` would also stop
serving the live app.
