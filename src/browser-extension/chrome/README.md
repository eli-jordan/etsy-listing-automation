# Listings (Chrome extension)

The custom-designs extension (plan PR 15, ADR-0066). Seller guide:
[docs/guides/chrome-extension.md](../../../docs/guides/chrome-extension.md).

```
npm ci
npm run typecheck   # against src/ui/src/api/schema.ts: a changed endpoint fails here
npm run lint
npm test            # vitest: the Etsy page reader and the service worker's logic
uv run python scripts/build_extension.py --out <dir>   # a build anywhere but the install
uv run python scripts/extension_dev_server.py --receipt <id>   # the app on :8765, a throwaway order
```

| Path | What |
|---|---|
| `public/manifest.json` | Manifest V3. Keep the `key`: it pins the extension id |
| `public/icons/` | The toolbar and extensions-page icons, made by `scripts/make_extension_icons.py` |
| `src/api.ts` | The app's `/api/extension/*` endpoints, typed from the generated schema |
| `src/etsy/selectors.ts` | Every dependency on Etsy's markup (spike 6) |
| `src/etsy/page.ts` | Reading the inbox and threads, inserting a proof, marking unread |
| `src/etsy/ship-by.ts` | Filling Etsy's *Update ship by date* dialog, and seeing the seller confirm it |
| `src/etsy/fixtures/` | Synthetic Etsy pages for the tests (see its README) |
| `src/background/` | The service worker: captures and sends, version reloads, the hourly check |
| `src/background/send-flow.ts` | Per receipt: hand-off, insert, send, undo and their expiry; every capture goes through it |
| `src/content/` | The content script and the panel, rendered in a shadow root |
| `src/popup/` | The toolbar popup |
| `src/faces.ts`, `src/fonts/` | The app's faces, bundled for the popup and Etsy's pages (OFL) |

## The install contract

The seller loaded this extension unpacked on 2026-12-02. Every build updates it in place.

| What | Value | Why |
|---|---|---|
| Extension id | `gldimlijihppolajjcnaokplbapnimfj` | Pinned by `key`; the app allows this origin |
| Private key | `~/.etsy-listings/browser-extension/key.pem`, outside the repo | Only for packing a `.crx`, which unpacked loading doesn't need |
| Install folder | `~/.etsy-listings/browser-extension/chrome` | What *Load unpacked* points at; survives checkouts and worktrees |
| Build | `scripts/frontend_gate.py build` (Servy's pre-launch), or `scripts/build_extension.py` | Vite builds into `chrome.building`, which is stamped and swapped in, so Chrome never reads a half-built extension. CI never writes there |
| Version | `<commit>[-dirty]-<UTC stamp>` in the manifest's `version_name` and `build.json` | The app serves it from `GET /api/extension/version` |

## Updates (extension-updates.md)

The service worker asks the app for the built version on start, every five minutes and
before each capture or insert. When it differs from the loaded manifest's `version_name`,
the worker calls `chrome.runtime.reload()`, after any *Insert proof* in progress. Chrome
then reads the new folder, and `onInstalled` injects the content script into open Etsy
tabs again. Every other request carries `X-Extension-Version`; a 409 triggers the same
check. If the app's build doesn't arrive after a reload, the worker waits ten minutes
before trying that build again, so it can't reload in a loop.

Lessons the skeleton taught (2026-12-02): take the loaded version from
`chrome.runtime.getManifest()`, because the MV3 worker restarts when idle; content scripts
ask the worker for anything from the app or the extension's files.
