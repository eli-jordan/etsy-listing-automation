# naturally-inked-workbench

Automates listing print-on-demand t-shirt designs on Etsy: renders custom
mockups, configures the product in Printify, and creates a reviewable Etsy
draft — idempotently, so re-running against unchanged inputs changes nothing.

## Documentation

- [Getting started](docs/guides/getting-started.md) — a hands-on walkthrough.
- [Infrastructure setup](docs/guides/setup.md) — the Printify and Etsy accounts and
  credentials the tool needs outside this repo.
- [Documentation index](docs/README.md) — features, research, reference and history.
- [Architecture decisions](docs/adr/README.md) — decision rationale and constraints.
- [Architecture](docs/architecture.md) — module boundaries, data flow and the
  invariants the code relies on.

## Setup

Requires [uv](https://docs.astral.sh/uv/) and Python 3.12+ (uv manages the
interpreter and virtualenv for you).

```bash
uv sync
```

This installs runtime and dev dependencies into `.venv/` and the
`etsy-listings` CLI in editable mode.

Frontend development also needs Node.js 24 (Node 26's built-in `localStorage` breaks the jsdom tests):

```bash
cd src/ui
npm ci
```

Installing a published wheel needs no Node: it ships the built SPA inside the
package (`etsy_listings/server/static`). Building a release wheel with `uv build`
requires Node and always runs `npm ci` and `npm run build` in `src/ui` through
`hatch_build.py`, so existing assets cannot hide stale source; the sdist
carries that source and lockfile instead of built assets. Editable installs
serve `src/ui/dist/` directly and reuse it when present; without npm or
assets, they support Python development and warn that the UI has no frontend.

## Workspaces

The tool and your data are separate. Your **workspace** — `shop.yaml`,
`designs/`, `listings/`, `mockup-templates/` — is a directory you own, never
this repository. Commands find it by walking up from the current directory for
`shop.yaml`; pass `--root <path>` or set `ETSY_LISTINGS_ROOT` to point at one
explicitly.

## Running the CLI

`uv run etsy-listings --help` lists every command, and `<command> --help`
its options.

```bash
uv run etsy-listings auth --root ~/etsy-listings   # store the Printify and Etsy credentials
uv run etsy-listings auth printify|etsy            # ...or one of them
uv run etsy-listings setup --root ~/etsy-listings  # create a workspace, or fill in what it lacks
uv run etsy-listings new [<design>]                # create a listing: design, garment, provider
uv run etsy-listings plan <listing>|--all          # show what apply would change
uv run etsy-listings apply <listing>|--all         # make those changes; --publish also publishes
uv run etsy-listings unlock <listing>              # clear a Printify product stuck publishing
uv run etsy-listings ui                            # serve the web UI (--host, --port)
uv run etsy-listings simulator                     # fake buyers on a copy of the workspace (--reset, --port, --static)
uv run etsy-listings perf-dashboard                # charts of how long pages, requests and deploys take
uv run etsy-listings backup init|run|check         # set up, run or check the restic backup
uv run etsy-listings backup snapshots|status       # list snapshots; show the configuration
uv run etsy-listings backup restore <snapshot> <folder>  # restore into a new folder
uv run etsy-listings marigold setup|status|update  # install or check the template-preparation worker
```

### Editing the simulator UI

In a source checkout, run `npm ci` in `src/ui` with Node 24. Start
`uv run etsy-listings simulator --root <your-workspace>` at the repository root.
Open [Orders](http://localhost:8100/orders) or the [buyer inbox](http://localhost:8100/messages).
Vite shows frontend saves on both pages. Use `--static` for the last built UI.
The installed wheel and network bindings such as `--host 0.0.0.0` always use
the built UI. Full reloads can reset forms. Python changes need a restart.

Run `npm run test:simulator` in `src/ui` to check the development server's routing.

### Keeping the server running (Windows)

A [Servy](https://github.com/aelassas/servy) service, `etsy-listings-server`,
keeps `etsy-listings ui --port 8000` running from the clone's main checkout.
It starts at boot, without anyone signing in, and Servy restarts the server
whenever it exits. Before each start it rebuilds the SPA (`npm run build`); a
failed build still starts the server, on the previous build.

Install Servy (`winget install aelassas.Servy`), then from an elevated
PowerShell in any worktree:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install_server_service.ps1
```

It asks for your Windows password, because the service runs as you (for the
workspace, the uv cache and the AI CLIs' logins), and passes it
`ETSY_LISTINGS_ROOT` and your user `PATH`, which services do not otherwise
get. Re-run it to change the configuration; it reinstalls the service.

To pick up a new `main`, restart the service. Servy gives your account start
and stop rights on it, so this needs no admin shell:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\restart_server.ps1 -Update
```

`-Update` fast-forwards the main checkout and runs `uv sync` first; leave it off
to restart on what is checked out. The script is `sc.exe stop etsy-listings-server`,
then `sc.exe start etsy-listings-server` once it has stopped, then a wait for the
port. `servy-cli` and Servy Manager do the same but ask for admin.

To turn auto-restart off, `sc.exe stop etsy-listings-server`, and from an
elevated shell `sc config etsy-listings-server start= demand` if it should stay
off after a reboot (`start= auto` and `sc.exe start` to undo). Stopping kills the
server, so an apply in progress stops mid-step; re-run it afterwards. Logs are in
`%LOCALAPPDATA%\etsy-listings\server\` (`server.log`, `ui-build.log`).

## Shop administration

Open **Admin** in the sidebar of `etsy-listings ui` to inspect connected shops
and edit the workspace's listing defaults. Selectors save on blur. Failed
lookups retain saved choices; use **Retry lookups** or return to the window
after creating a profile, policy or partner on Etsy to refresh the lists.
Under **Settings**, Batch AI ranges from 1 to 8 drafts at once. A completed
slider action saves the limit for the next dispatch; active drafts finish and
editor runs do not use batch slots. Market SEO scoring uses draggable dividers,
or Left/Right arrows with Shift for five-point steps. Shares total 100%; zero
means Not counted. Loading relative weights does not rewrite them. **Reset to
defaults** restores only the market weights.

Settings saves use `settings.yaml`'s own revision. On a conflict, reload before
making the change again. An invalid file shows its rejected key and stays
unchanged; fix it in your editor, then choose **Check file again**. A failed save
keeps the edit available for **Retry save**. AI providers and time limits are
not editable in this version of Settings.

Currency changes require acknowledgement and convert no prices. Existing
listing files and remote listings stay unchanged; a saved price in the old
currency may need an explicit edit before deployment. The picker offers 21
Etsy Payments currencies, excluding VND because the current minor-unit model
assumes two decimals. If `shop.yaml` changes externally, reload it when prompted
before editing again. See the [Admin requirements](docs/features/admin-page-20261030/plan.md).

## The calibrator

Templates are calibrated in a browser, against the *real* renderer:

```bash
uv run etsy-listings ui --root <workspace> --port 8000   # backend
cd src/ui && npm run dev            # frontend, proxies /api to :8000
```

Open the Vite dev server's URL (default `http://localhost:5173`). Every quad
drag or slider change debounces a request to the backend, which re-renders
through the same pipeline `apply` uses — there is no approximate render path.
"Save" writes `template.yaml`.

Use the pencil beside a template's name to rename it. Listings, listing templates,
garment profiles and batches follow, and nothing is re-uploaded to Etsy.
Do not rename the folder by hand: that breaks every reference to it.

Each editor has two views of the same template:

- **Calibrate** — the draggable canvas, rendered downscaled (longest edge 900px)
  so a drag is live. Corner handles reshape the quad; hold **shift** to resize
  the whole box about the opposite corner, or **alt** to resize about its
  centre, keeping the shape. A colour-matrix set picks its working colour from
  the dropdown beside the tabs.
- **Preview** — full-size renders, exactly what `apply` will write. Opening the
  tab renders the set; changing a box afterwards does not (a twelve-colour set
  is real work), so **Re-render** turns red instead. Click any preview to open
  it large, with a 1:1 view and arrow keys to step through the set.

### Frontend commands

Run from `src/ui/`:

```bash
npm run dev           # Vite dev server
npm run build         # production build -> dist/
npm run typecheck     # tsc, strict
npm run lint          # eslint
npm run format        # prettier --write (`poe check` runs this)
npm run format:check  # prettier --check (CI runs this)
npm run test          # vitest, every project (node, dom, design)
npm run test:coverage # node + dom projects with the coverage gate
npm run test:design   # design prototype tests (required, not coverage)
npm run gen:api       # regenerate src/api/schema.ts from docs/openapi.json
npm run check:api     # fail if src/api/schema.ts is stale (poe check and CI run this)
```

After changing a FastAPI endpoint's shape, regenerate the typed client — it is
generated, never hand-written. `poe check` and CI fail when either file is stale:

```bash
uv run python scripts/export_openapi.py   # writes docs/openapi.json
npm run gen:api                            # from src/ui/
```

## Development

One command fixes and formats in place, then runs every gate, including the
coverage gates for Python and the frontend (it skips the frontend when npm is
not on PATH):

```bash
uv run poe check
```

The checks are [poethepoet](https://poethepoet.natn.io/) tasks defined once in
`pyproject.toml`; `uv run poe` lists them. The individual steps:

```bash
uv run poe format              # ruff format .
uv run poe fix                 # ruff check --fix (never fails; `poe ruff` reports)
uv run poe lint                # report only: format check, ruff, mypy, import contracts
uv run poe test                # pytest on every core (pytest-xdist) with the branch-coverage gate
uv run poe frontend            # prettier, eslint, tsc, vitest + coverage, prototypes
```

CI ([ci.yml](.github/workflows/ci.yml)) runs the same tasks on pull requests:
`poe lint` once in its `quality` job, and the tests on Ubuntu and Windows.
The Python coverage job explicitly excludes browser and e2e tests. A separate browser job runs on pull requests, pushes to `main`
and manual runs, in parallel with the other gates. The [e2e workflow](.github/workflows/e2e.yml)
uses real services and runs only on `main` or manually.

### The public website

[pages.yml](.github/workflows/pages.yml) publishes the product site on each push
to `main` that changes `site/`. To preview it at <http://localhost:8080>:

```bash
uv run python site/build_site.py && uv run python -m http.server 8080 -d site/dist
```

### Tests

Branch coverage must stay at or above **85%**. It isn't on by default, so
running one file doesn't trip a gate it could never meet; the gate lives in
`poe test` and `poe check`. `uv run pytest --cov --cov-report=html` then opening
`htmlcov/index.html` shows which branches are missed.

```bash
uv run pytest tests/core/unit/test_money.py                      # one file
uv run pytest tests/core/unit/test_money.py::test_parses_amount_and_currency  # one test
uv run pytest -k "currency"                                   # by keyword
uv run pytest -m browser                                       # only the browser tests
STYLE_SNAPSHOT_DIR=<dir> uv run pytest -m capture              # opt-in: computed-style snapshot (compare with scripts/style_diff.py)
env -u ETSY_LISTINGS_ROOT uv run pytest -m speed               # opt-in: how long the pages take, against their limits
uv run pytest -m "not browser and not e2e"                     # hermetic layers
uv run pytest --update-goldens                                 # regenerate render goldens
uv run pytest -m e2e                                           # real Printify/Etsy; see below
```

The **browser layer** drives the calibrator in real chromium via playwright
against the built SPA. It needs a one-off setup, and skips with a message naming
the missing step otherwise:

```bash
uv run playwright install chromium
cd src/ui && npm run build
```

The **capture** style snapshot (`tests/browser/test_style_snapshot.py`) records
every element's computed style rather than asserting anything, so no selection
runs it unless `-m` names `capture`. Set `STYLE_SNAPSHOT_DIR`, run it before and
after a stylesheet change, and compare the two with `scripts/style_diff.py`.

The **speed** check (`tests/browser/test_speed.py`) times the built app on a
local and on a slow link, prints a table, and fails when a time is over its
limit. It runs only when `-m` names `speed`. Build `src/ui` first, and run it
with nothing else running. `SPEED_REPORT=<file>` also writes every run as JSON.
Compare times only with those of the same machine.

The **e2e layer** talks to the real Printify and Etsy shops and is never part of
a default run. It needs `PRINTIFY_API_TOKEN`, or `ETSY_LISTINGS_ROOT` pointing at
a workspace whose `.env` carries the credentials:

```bash
ETSY_LISTINGS_ROOT=/path/to/workspace uv run pytest -m e2e
E2E_REAL_AI=1 ETSY_LISTINGS_ROOT=/path/to/workspace uv run pytest -m e2e tests/e2e/test_ai_run_e2e.py   # through T3 Code
ETSY_LISTINGS_ROOT=/path/to/workspace uv run pytest -m e2e tests/e2e/test_phase3_publish_e2e.py::test_the_full_cycle_from_nothing_to_a_media_complete_draft   # the Phase 3 journey alone
E2E_REAL_T3=1 env -u ETSY_LISTINGS_ROOT uv run pytest -m e2e -s tests/e2e/test_custom_design_real_t3_e2e.py   # a custom order's design runs through real T3 Code (local only)
gh workflow run e2e --ref <branch> -f k=test_custom_deploy_e2e   # one part of the layer on GitHub
gh workflow run e2e --ref <branch> -f real_printify_order=true   # also a real Printify order, cancelled at once
```

The custom deploy e2e deploys a custom listing to a real Etsy draft, compares it
field by field with one of the shop's Printify-created listings (uploaded as the
`e2e-artifacts` artifact), and orders from it. Its Printify order is faked unless
`real_printify_order` is on: Printify can't delete an order, so turn it on only when
the Printify order code changes and before launch. The real-T3 run needs T3 Code
running and a Vulkan GPU, uses a throwaway T3 project and a local fake Kie, and
spends nothing.

Each live case arranges its own state. The Phase 3 publish cycle is one
journey whose milestones (first apply, idempotent plan, media order, videos,
unchanged re-apply) run in order against copy unique to the run, so a failure
names its milestone and cleanup can always find the product it made.

No real designs or garment photography live in this repo. Golden and behaviour
tests use procedurally generated fixtures; regenerate them (deterministically)
with `uv run python scripts/generate_test_assets.py`.

## Windows notes

Development happens in **zsh under cygwin**, with Windows-native `uv`, Python
and `node` on its PATH. Run commands, tests and installs there rather than in
PowerShell or Git Bash: Git Bash mangles POSIX path arguments and puts its own
`bash` ahead of cygwin's, which breaks the `npm` launcher. `git` and `gh` work
from any shell. `core.fileMode` is deliberately `false` (Windows can't hold the
exec bit), and `LF → CRLF` warnings from git are harmless.

## Third-party assets

- **Fluent Emoji** (Microsoft, MIT licence): the image editor's built-in stickers, bundled in
  `src/etsy_listings/core/layers/stickers/fluent/` with their
  [licence](src/etsy_listings/core/layers/stickers/fluent/LICENSE.txt).
- **Google Fonts**: the fonts layers draw with are downloaded on first use into the
  workspace's `.cache/fonts/`, each under its own licence; none ship with the app.

## Contributing with AI agents

[AGENTS.md](AGENTS.md) holds the working rules for coding agents.

### Marigold runtime

Marigold inference is an optional authoring dependency on native Windows x64
with an NVIDIA GPU. macOS on Apple silicon also works, for testing; its maps
differ slightly from Windows ones, so measure quality and speed on Windows.
`etsy-listings marigold setup` installs a pinned Python and worker environment,
verifies the pinned model weights, and runs normals, lighting and depth before
selecting the installation. No workspace is needed for these commands. Packages
and weights live under `<home>/.etsy-listings/marigold`, separate from the
production imaging dependencies. `status` and template preparation never install
packages or download weights.

`marigold update` keeps previous installations and an active job's engine
selection, and repairs a damaged installation into a new directory. A failed
setup does not replace the last usable installation. `status --json` reports
the engine's capabilities and its operational bounds. Measurements are recorded
in the [Marigold runtime report](docs/features/marigold-20261001/runtime-validation.md).
