# Studio assist (Chrome extension) — skeleton

The seller's Chrome already has this extension loaded (2026-12-02), as an unpacked
extension from a fixed folder. Every later build updates it in place, with no step by the
seller. This skeleton exists to fix the install; the real extension is plan PR 15
(`docs/features/customizable-designs-20261201/plan.md`), which replaces these files.

## The install contract (keep all of it in PR 15)

| What | Value | Why |
|---|---|---|
| Extension id | `gldimlijihppolajjcnaokplbapnimfj` | Pinned by `key` in `manifest.json`; the app allows this origin |
| `key` | the public key in `manifest.json` | Never change it: a new key is a new extension id, and the seller would have to load it again |
| Private key | `~/.etsy-listings/browser-extension/key.pem`, outside the repo | Only needed to pack a `.crx`, which unpacked loading doesn't |
| Install folder | `~/.etsy-listings/browser-extension/chrome` (the app's user directory) | What the seller pointed *Load unpacked* at; survives checkouts and worktrees |
| Build | `uv run python scripts/build_extension.py` | Copies into `chrome.building`, stamps the version, swaps it in, so Chrome never reads a half-built extension |
| Version stamp | the same `<commit>[-dirty]-<UTC timestamp>` in `manifest.json` `version_name` and in `build.json` | See self-update below |

## Self-update (verified 2026-12-02)

The service worker re-reads `build.json` from the install folder every 30 seconds
(`chrome.alarms`). An unpacked extension reads its files from disk on every fetch but its
manifest only when it loads, so `build.json` differing from the loaded manifest's
`version_name` means a new build is waiting, and `chrome.runtime.reload()` loads it. On
reload it re-injects the content script into open Etsy Messages tabs. Two rebuilds in a
row were each picked up within about 30 seconds, and the open tab showed the new build
without a refresh.

Lessons for PR 15:
- Take the loaded version from `chrome.runtime.getManifest()`, never from a variable: the
  MV3 service worker restarts when idle and forgets it.
- A content script can't `fetch` the extension's own files unless they are listed in
  `web_accessible_resources`; ask the service worker with `chrome.runtime.sendMessage`.
- PR 15 moves the version check to the app (`GET /api/extension/version`, per
  `extension-updates.md`) and folds the build into `scripts/frontend_gate.py build`.
  Until the app serves that endpoint, keep the `build.json` check so updates keep working.

## Not yet tested
- Whether a build that adds a permission reloads without the seller's click on
  `chrome://extensions`.
- The popup's connection check to the app on `localhost:8000`.
