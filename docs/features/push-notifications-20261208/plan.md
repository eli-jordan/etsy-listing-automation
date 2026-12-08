# Push notifications implementation plan

Written 2026-12-08 from the [spec](spec.md), the [technical design](technical-design.md) and the
[interactions document](interactions.md). Status: implemented 2026-12-08 as PRs #354-#359, merged to `main`
after the seller's iPhone check. This plan owns the delivery sequence:

- **spec.md** owns what the feature does;
- **technical-design.md** owns how it is built, with ADR-0072;
- **interactions.md** owns UI behaviour.

Cite their sections rather than restating them.

The clickable source is the marver board **Push notifications and badge**
([`src/ui/design/scenes/push-notifications/`](../../../src/ui/design/scenes/push-notifications/)).
Run `npx marver dev` from `src/ui`, select the board and press **P**. Interactions, *What to copy
and what not to*, says which parts are the design and which are stand-ins.

## Decisions

| Id | Decision |
|---|---|
| P0 | Every delegate runs on `claudeAgent` `claude-opus-5-5` at **medium** effort, whatever the PR's difficulty. Fall back down the implement-stack skill's table only when Claude has no headroom. |
| P1 | Server first, then the iPhone side, then what pushes. PR 1 can store devices and send a test push; PR 2 lets the phone turn on and receive that test; PRs 3 and 4 add the pushes. Each PR is mergeable alone: nothing pushes until a device has turned on, and the notifier seeds its state silently on its first check (technical design, *The notifier*). |
| P2 | The stack base (PR 0) holds the Home Screen app and refresh work already built on `research/mobile-pwa-experience` (manifest, icons, favicon, root files served by `_serve_frontend`, safe-area padding, the refresh signal and pull to refresh), these docs, ADR-0072 and the board. Push needs the manifest and the root-file serving. |
| P3 | The mockup's Orders list and order page are stand-ins with out-of-date styles. No PR changes the app's Orders screens to match them (the seller's instruction, 2026-12-08). |
| P4 | Nothing in CI reaches Apple. The sender is a protocol with a recording fake; the payload and claims are tested with `pywebpush.webpush` patched. PR 5 has the seller run a written check on the real iPhone. |
| P5 | The simulator sends no push unless started with `--push` (technical design, *Sending*; ADR-0072, *Consequences*). The flag is how the seller tests on the phone before going live: a simulator on its own port behind its own Tailscale Serve port (the seller's test copy uses `tailscale serve --https=8443`). |
| P6 | The GitHub e2e workflow runs once, on the top of the stack (G4), because no PR touches deploy, the editor or the Images tab. If it fails, bisect down the stack. |

## Delivery sequence

| PR | Title | Difficulty |
|---|---|---|
| 0 | Stack base: Home Screen app, refresh, docs and mockups | — |
| 1 | Push core: keys, devices, sender, settings and API | standard |
| 2 | The iPhone side: service worker, turning on, Admin section, card and badge | standard |
| 3 | Orders that need you: the notifier and its minute job | hard |
| 4 | Shop alerts, the Etsy sign-in warning and the morning roll-up | standard |
| 5 | Going live: guide and the iPhone check | mechanical |

Size: aim for under about 1,500 changed lines per PR, not counting the regenerated OpenAPI and
client files and lockfiles. A PR that can't fit splits at a seam the orchestrator agrees, not
mid-feature.

### PR 0 — Stack base: Home Screen app, refresh, docs and mockups

Not implemented by a delegate; the orchestrator commits it on a branch from `main` (after
`research/mobile-pwa-experience` is updated from `main`) and opens its PR.

Scope:

- The Home Screen app and refresh work (P2): `src/ui/index.html`, `src/ui/public/`,
  `scripts/make_app_icons.py`, `server/api/app.py` (`_serve_frontend`),
  `tests/server/behaviour/test_frontend_files_api.py`, `src/ui/src/shell/refresh.ts` and its
  test, the hooks and pages moved onto it, `src/ui/src/phone/usePullToRefresh.ts`,
  `PullToRefresh.tsx`, `shell.css`, `AppShell.tsx`, the phone shell browser test, and the two
  `src/ui/AGENTS.md` bullets.
- These four documents, ADR-0072 and its row in `docs/adr/README.md`, and a *Push notifications*
  row in `docs/README.md`'s features table.
- `src/ui/design/`: the `push-notifications` and `pwa-icon` scenes, their boards, the pwa-icon
  assets, the push board's comments and `manifest.json`.
- Not `src/ui/prototypes/` (throwaway; the technical design keeps what they found).

Exit when: the PR is open, G1, G2 and G3 pass on it, and the board opens with its eleven
frames.

### PR 1 — Push core: keys, devices, sender, settings and API

Technical design: *Keys*, *Devices*, *Sending*, *Settings*, *API*. ADR-0072.

Scope:

- Add `pywebpush>=2,<3` and the mypy overrides.
- `core/push/keys.py`, `devices.py`, `sender.py` (`Push`, `PushSender`, `WebPushSender`,
  `RecordingSender`, `NoSender`).
- `create_app` takes a push sender; `hosting.serve` passes `WebPushSender`; the simulator
  passes `NoSender`, or `WebPushSender` when started with `--push` (P5).
- The `notifications` settings section, editable through the workspace settings API.
- `server/api/push.py` with the five routes; export OpenAPI and regenerate the client.

Exit when:

- tests cover: the key made once and reused; add, replace by endpoint, lookup, remove; `GET`
  never returning an endpoint; refusing an `http:` origin; the test push's payload
  (declarative shape, `navigate` on the device's origin, `app_badge` as a string) and claims
  (a fresh dict, `sub` = origin without its port) with `webpush` patched; a 410 removing the device; a network
  error returning a failed delivery; the simulator's app having `NoSender` without `--push`
  and `WebPushSender` with it;
- the settings section reads its defaults and saves through `PATCH`;
- G1 and G3 pass.

### PR 2 — The iPhone side: service worker, turning on, Admin section, card and badge

Interactions: *The one-time card*, *Turning on*, *Admin → Notifications*, *The badge in the
app*, *Where a push opens*. Technical design: *The app*.

Scope:

- `src/ui/public/sw.js`, registered from `main.tsx`; `/sw.js` served with `Cache-Control:
  no-cache`.
- `src/ui/src/push/`: `support.ts`, `usePush.ts`, `useAppBadge.ts`; the shell listens for the
  worker's `{ open }` message and navigates.
- `pages/admin/NotificationsSection.tsx` in every state from interactions' table, with the
  switches, roll-up time and devices; `notifications` added to Admin's sections after Connected
  shops (desktop list and phone chips).
- The Dashboard's one-time card.
- `useAppBadge` in `AppShell`.

Exit when:

- Vitest covers each push state (unsupported, Safari outside the Home Screen app, off, on,
  denied), turning on (permission asked inside the tap, subscribe, save, badge set), a refused
  permission, turning off, the test, removing another device with confirmation, the card's four
  conditions and Not now, the badge following the count and clearing at 0, and navigation on an
  `{ open }` message;
- a browser test shows the desktop's "Notifications go to iPhones" state, a switch and the
  roll-up time saving, and no card on the Dashboard outside the Home Screen app;
- a test confirms `/sw.js` is served with `no-cache`;
- screenshots of the section's phone states sit beside the board's frames in the PR body;
- G1, G2 and G3 pass.

### PR 3 — Orders that need you: the notifier and its minute job

Technical design: *What needs the seller*, *Wording*, *The notifier*, *The job*. Spec: *What
pushes*, *Catch-up*.

Scope:

- `core/push/needs.py`, sharing the Orders list's grouping (extract a helper from
  `order_list.py` if needed, so the two can't drift).
- `core/push/wording.py`: every reason in the wording table, the summary.
- `core/push/notifier.py` with steps 1–5, 8 and 9 (alerts and the roll-up come in PR 4; leave
  the seams).
- The `push` timed job, every minute, through the job gate.

Exit when:

- tests with a fixed clock and `RecordingSender` cover: seeding with no state file; no devices;
  one new order; several in one check → one summary; re-entry; an order staying in Needs you;
  each kind switched off (no push, recorded, still in the badge); a custom reason turning into
  a due follow-up; the badge counting every needs-you order; catch-up (state written, server
  stopped, orders change, next check pushes one summary); a send failure still writing the
  state;
- one wording test per reason, a buyer with no first name, and the summary's "and 2 more";
- a test proves the notifier's needs-you set equals the Orders list's Needs you group for a
  fixture workspace with every reason;
- the job is registered and runs at start when overdue (scheduler test);
- G1 and G3 pass.

### PR 4 — Shop alerts, the Etsy sign-in warning and the morning roll-up

Technical design: *Alerts*, *The notifier* (steps 6 and 7). Spec: *Shop alerts*, *Morning
roll-up*. Interactions: *The Etsy sign-in warning*.

Scope:

- `core/push/alerts.py` over the four existing conditions; the backup overview passed in from
  `create_app`.
- The Etsy refresh token's end date on the connections API; the warning and the Etsy row's
  sub-line in Connected shops; the warning dot on the phone chip.
- Notifier steps 6 and 7.

Exit when:

- tests cover: each alert pushing once when it opens, not again while open (including the
  sign-in days counting down), again after it clears and reopens, nothing with *Shop alerts*
  off; the roll-up before, at and after its time, once a day, skipped with nothing to say,
  sent at start later the same day, not sent for a previous day, its title and oldest line,
  its alert lines, muted kinds left out, and alerts alone when no orders wait; a roll-up and a
  new-order push in the same check;
- Vitest covers the sign-in warning and the chip dot; the connections API test covers the new
  field;
- G1, G2 and G3 pass.

### PR 5 — Going live: guide and the iPhone check

Technical design: *Going live*.

Scope:

- `docs/guides/iphone-notifications.md`.
- `src/ui/AGENTS.md`: one bullet on the push module, the service worker and that only the
  shell sets the badge.
- `docs/features/push-notifications-20261208/check.md`: the steps the seller runs on the iPhone
  with the orchestrator, and a place to record the result:
  1. Tailscale Serve on, the app added to the Home Screen from the `ts.net` address;
  2. the Dashboard card, Allow, Admin on, **Send a test**: it arrives and the badge shows the
     count;
  3. the next real order or follow-up that needs the seller: one push, and the tap opens it;
  4. the roll-up time set two minutes ahead: one roll-up;
  5. Turn off on this iPhone: the badge clears and nothing more arrives.

Exit when: the guide and check are merged, G1 and G3 pass, G4 passes on this PR's head (P6), and
the seller has run the check and its result is recorded. A failed step goes back to the PR that
owns it.

## Shared gates

| Id | Gate |
|---|---|
| G1 | `uv run poe check` passes (with `PYTEST_XDIST_AUTO_NUM_WORKERS=4`, and `env -u ETSY_LISTINGS_ROOT`). |
| G2 | `uv run pytest -m browser` passes, after `npm run build` in `src/ui`. |
| G3 | CI is green on the PR's final head. |
| G4 | The GitHub e2e workflow passes on the PR's final head (`gh workflow run e2e --ref <branch>`), one run at a time. Only PR 5 (P6). |

## Follow-ups

- Delete `src/ui/prototypes/` once the stack merges (or before, if the seller says so).
- If the one-minute `receipts.listed()` grows slow as orders pile up, keep a needs-you index
  updated in `OrderStore.save` instead (technical design, *Shape*).
