# AGENTS.md

Automation that takes a print-on-demand t-shirt design from a file to a reviewable Etsy draft: renders mockups locally, configures the product in Printify, patches the Etsy listing. Idempotent — re-running against unchanged inputs makes no remote changes. Python 3.12+ (uv, hatchling, Typer, pydantic v2, httpx, OpenCV + Pillow, ruff, mypy, pytest) with a React + TypeScript + Vite frontend.

Check the tree or [docs/architecture.md](docs/architecture.md) before assuming a
module, command or test exists. [docs/README.md](docs/README.md) indexes current
requirements, guides, research and decisions.

## Project map

```
src/etsy_listings/
  core/ transport-independent backend; no FastAPI, Typer or terminal/prompt imports
    workspace/ root discovery, path resolution, the only code that knows the directory layout;
      locks.py the process-wide keyed locks (listing, mockup-template, listing-template);
      listing_documents.py is the only way to read/edit/write listing.yaml, and takes each listing's lock;
      template_state.py is the only way to read template.yaml (absent, unreadable, needs repair, loaded);
      sqlite.py (ADR-0078) the shared WAL SQLite layer for .cache/cache.db and .state/state.db (with .state/state.snapshot.db promotion and handle teardown); state_kv.py typed kv_state persistence
    config/ pydantic models, Money, slugs, listing_validation.py (every local refusal),
      artwork.py (ADR-0053: which file each garment colour prints; every reader asks it)
    engine/ Stage protocol, Change vocabulary, lockfile, plan/apply/run, lifecycle, stages/
    render/ pure render passes, frozen RenderConfig, pipeline
    preparation/ explicit native runtime and pinned worker; safe prediction files, no model imports on CPU paths
    clients/ printify/ and etsy/ — transport, models, fakes
    garment_shape/ a custom listing's garment on Etsy: facts.py (pure data, which blanks have a shape), cells.py (listing cells), offerings.py (written and read back)
    ai/ SEO/brief tasks (run as T3 Code threads by application/ai/t3_provider.py), prompts, proposals
    layers/ an image's layers: images.py (LayeredImages) is the only way to check or draw a listing's layered
      images; files.py (LayerFiles) is the only way to read, save or search layer files, components.py owns the
      graphic components, renderer.py is the Node worker
    market/ market-informed SEO research
    telemetry/ timings of requests, runs and slow work, in `.cache/telemetry/telemetry.db`; read docs/guides/performance-timings.md before looking for what is slow
    performance_dashboard/ the Grafana that charts those timings; its charts are dashboards/*.json
    listing_templates/ template conversion, validation and frozen content capture
    batches/ staging, naming, archive inspection and ordinary listing creation
    application/ operations shared by server and CLI, one module per workflow, no re-exports: listing reads, edits,
      creation, rename/delete, pricing plans; calibrator (mockup_templates, template_rename), listing-template library, batch staging
      and workflow; the wizards' credentials, workspace_setup, shop_discovery, garment_profiles;
      deploy/ (Deployments) and ai/ (AiCoordinator) run coordinators; state_import.py (one-time transactional legacy .state/ import into state.db); dependencies.py host seams; refusals.py
    listing_artifacts.py moves/removes everything keyed by a listing name (dir, renders, previews, snapshot, proposal)
    connections.py errors.py client wiring, UserFacingError
  cli/ Typer app; auth.py setup.py new.py sequence the wizards, credentials.py pickers.py their terminal side,
    prompts.py terminal.py the prompt backend and encoding guard; ui.py is the only module that may import server (server.hosting)
  server/ FastAPI api/ (routes, schemas, SSE, request caches), hosting.py startup; release wheels carry the built SPA in server/static/
src/ui/ React/npm project (see src/ui/AGENTS.md)
tests/ core/ server/ cli/ by owner, then layer (unit, golden, behaviour, contract); shared browser/ e2e/ fixtures/,
  doubles in tests/support/; project-wide build/CI tests (packaging, CI selection, OpenAPI export, import contracts,
  protected test imports) directly in tests/
site/ public product website: whole pages in pages/, shared parts in parts/, assets/ copied as is; build_site.py puts them together
docs/ guides/, features/<topic>-YYYYMMDD/, adr/, reference/, research/, history/, architecture.md
scripts/ agent_lint.py (lint hook) + agent_lint_gate.py and agent_lint_rules.txt (its gate), frontend_gate.py, setup_worktree.py (T3 worktree setup), install_server_service.ps1 (Servy service keeping the main checkout's server up; README) + restart_server.ps1 (no-admin restart, `-Update` pulls main first), generate_test_assets.py
.githooks/ pre-commit (the lint backstop for every commit)
```

Each package's `__all__` lists its exports, and its `__init__.py` docstring states its purpose and anything it withholds that the Import Linter contracts in `pyproject.toml` do not already enforce. Read both, and those contracts, before reaching into a submodule.

The tool lives here; user data (`shop.yaml`, `designs/`, `listings/`, `mockup-templates/`, `.state/`, `.cache/`) lives in a separate workspace directory found by walking up from cwd for `shop.yaml` (`ADR-0013`). Derived metadata and the listing index live in `.cache/cache.db` (disposable, excluded from restic); operational records live in `.state/state.db` (snapshotted via `sqlite3.backup()` to `.state/state.snapshot.db` before backup, promoted on restore/open, `ADR-0078`). Never write user data into this repo or assume cwd is the workspace.

<important if="you need to run commands to build, test, lint, or generate code">

Run all of these in cygwin zsh from the repo root (see Environment).

```
uv sync # install deps + create .venv
uv run poe check # fix + format, then lint + typecheck + import contracts + test (parallel, xdist) + coverage gate, Python and frontend
uv run poe lint # report-only lint (CI's quality job); `uv run poe` lists every task
uv run pytest -n auto # full suite on every core (pytest-xdist; excludes -m e2e by default)
uv run pytest tests/core/unit/test_money.py # one file
uv run pytest tests/core/unit/test_money.py::test_parses_amount_and_currency # one test
uv run pytest -k "currency" # by keyword
uv run pytest --cov # coverage, enforcing the 85% branch floor
uv run pytest --cov --cov-report=html # then open htmlcov/index.html
uv run pytest -m e2e # env-gated e2e layer (real shop, see Testing)
uv run pytest -m browser # playwright browser tests (the opt-in style snapshot and speed check excluded)
STYLE_SNAPSHOT_DIR=<dir> uv run pytest -m capture # opt-in: every element's computed style per screen, compared with scripts/style_diff.py
env -u ETSY_LISTINGS_ROOT uv run pytest -m speed # opt-in: page times on a local and a slow link, with limits; `npm run build` first, nothing else running; SPEED_REPORT=<file> also writes JSON
uv run pytest -m "not browser and not e2e" # hermetic layers (e.g. no chromium installed)
uv run playwright install chromium # one-off, enables the browser layer
uv run pytest --update-goldens # regenerate render goldens
uv run mypy src # strict type check
uv run lint-imports # Import Linter contracts in pyproject.toml (ADR-0052)
uv run ruff check . / ruff format . # lint / format
uv run python site/build_site.py && uv run python -m http.server 8080 -d site/dist # preview the public website
```

Frontend (`src/ui/`): `npm run dev|build|typecheck|lint|format|format:check|test|test:coverage|test:design|gen:api|check:api`. Vitest has three projects (`vitest.config.ts`): `node` for pure subjects, `dom` (jsdom + setup) for everything else under `src/`, `design` for prototype frames; `test:coverage` measures only node + dom, `test:design` is required separately. After changing a FastAPI endpoint's shape, regenerate the typed client (`ADR-0011`, never hand-written): `uv run python scripts/export_openapi.py`, then `npm run gen:api`. `tests/test_export_openapi.py` and `npm run check:api` fail when either generated file is stale.

A new T3 worktree runs `scripts/setup_worktree.py` (`uv sync`, `npm install` in `src/ui`, then `git config core.hooksPath .githooks`) from [t3.json](t3.json). T3 reads `t3.json` from the project root's checkout, not the new worktree, so a change to it takes effect only after it merges to `main`.

Human-facing setup, calibrator usage and contributor docs live in [README.md](README.md); this file holds only what an agent needs to act correctly. Keep the two commands lists in step.

CLI surface (`etsy-listings`): registered in `cli/app.py`, with `ui` in `cli/ui.py` and the `marigold`, `backup`, `design` and `pinterest` groups in their own modules. `etsy-listings --help` is the authority; do not assume a command exists because a historical plan lists it.

```
auth [printify|etsy] store and check the Printify and Etsy credentials
setup create a workspace, or fill in what it lacks (--replace-prompts: packaged prompts, keeping <name>.md.bak)
new [<design>] create a listing: pick a design, garment and print provider
plan <listing>|--all show what apply would change
apply <listing>|--all make those changes (--publish, which plan also takes: publish new and draft listings)
unlock <listing> clear a Printify product stuck publishing
ui [--host --port] serve the web UI over HTTP in the foreground; no native window
simulator [--workspace --reset --port --host --static] serve a buyer simulator: fake Etsy and Printify on a copy of the workspace, for testing custom and stock orders and their follow-ups by hand; Vite hot reload in a checkout unless --static
perf-dashboard [--port --no-browser] show the recorded timings as charts in Grafana, downloaded on the first run
backup init|run|check|snapshots|restore|status the workspace's restic backup
marigold setup|status|update install or check the template-preparation worker (Windows CUDA; macOS arm64 for testing)
pinterest pin|week|seo|turn ... what the pin-week agent calls in its T3 thread: a thin HTTP client to the running server (--server, else ETSY_LISTINGS_SERVER, else localhost:8000) that prints JSON; the seller never runs it
```
</important>

<important if="you are changing requirements, architecture decisions or documentation, or citing a decision">

[Feature specifications](docs/README.md#features) own current requirements;
[architecture](docs/architecture.md) owns current mechanism and invariants;
[ADRs](docs/adr/README.md) record decision rationale and constraints. Later
feature amendments override earlier requirements. Batch-creation interactions
override that feature's spec where they differ. The frozen documents under
`docs/history/` are context, not current authority.

Change an unworkable ADR explicitly, in its own documentation commit before
implementation. Rationale stays in the ADR or architecture; code cites
`ADR-NNNN` only where the reader needs the pointer at that spot. New feature folders
use the date their first document was created; shipped plans stay beside the
feature with delivery PR links. See the [documentation authority rules](docs/README.md#documentation-authority).
</important>

<important if="you are running commands, installing tools, or touching paths, encodings or prompts on this Windows/cygwin machine">

**Run commands, tests, linters, mypy, `npm` and installs in cygwin zsh** — not PowerShell, `cmd` or Git Bash. Git Bash mangles POSIX arguments (`/home/Admin` → `C:/Program Files/Git/home/Admin`) and puts its own `bash` ahead of cygwin's, breaking the `npm` launcher. `git` and `gh` are the exception and work from any shell. If a command fails in cygwin zsh, that is a real failure.

The repo is `/home/Admin/code/etsy-listing-automation` in cygwin, `C:\cygwin64\home\Admin\code\etsy-listing-automation` from Windows. `uv`, Python and `node` are Windows binaries on cygwin's PATH: the working directory translates, path *arguments* do not.

- `--root` / `ETSY_LISTINGS_ROOT` accept cygwin paths and translate them (`core/workspace/userpath.py`), so `--root` is declared `str`, not `Path`. Any new CLI option taking a user path needs the same treatment.
- The cygwin pty is not a Windows console. prompt_toolkit cannot prompt (`NoConsoleScreenBufferError`), so all interactive prompts go through `cli/prompts.py`'s plain-`input()` fallback — never call questionary directly. `isatty()` is False and the encoding is cp1252; `terminal.adopt_declared_encoding()` trusts `LANG`, `FORCE_COLOR` opts colour back in.
- A cygwin-only binary (e.g. `fzf`, a shebang script) is invisible to `shutil.which`. `cli/prompts.py` falls back to cygwin's `sh.exe`; any new external-command dependency needs the same two-step lookup. Find and run commands through an injected `core/ai/host.py` `CliHost`/`CommandHost`, not `shutil`/`subprocess` directly.
- `core.fileMode` is false in this repo. Leave it; do not commit mode-only changes. `LF → CRLF` warnings are noise.
- Synced workspaces (Google Drive) mark directories read-only and Windows then refuses `os.rmdir`. Use `remove_tree` (`core/workspace/trees.py`), not `shutil.rmtree`, for any tree this tool owns.
</important>

<important if="you are changing dependencies or versions in pyproject.toml">

- OpenCV and Pillow are **pinned to exact versions**: renders are hashed and compared to goldens, and a bump that shifts output bytes re-uploads every listing's images. Do not loosen the pins.
- Check Typer and Click compatibility together when changing either. Current
  constraints and resolved versions live in `pyproject.toml` and `uv.lock`.
- Node 24 is only needed for frontend work, not for installing the package. CI pins it: Node 26 (the LTS since late 2026) ships its own global `localStorage`, which shadows jsdom's, so the Vitest `dom` tests that use it fail there. Move the pin only after those tests pass on the newer Node.
</important>

<important if="you are adding or changing engine stages, hashing, rendering, workspace paths, credentials or clients, or prompts">

Read the **Invariants** section of [docs/architecture.md](docs/architecture.md) first: who may compute a diff or merge a lockfile, what may enter a hash, how a stage refuses, render purity, template kinds, path safety, credential resolution, and currency.
</important>

<important if="you are writing or modifying tests, or investigating test failures">

Layers (`ADR-0010`): unit, golden (per-pass and end-to-end renders), behaviour (in-memory fake clients), browser (`-m browser`, playwright over the built SPA), contract (cassette replay through real httpx), e2e (`-m e2e`), plus Vitest for the frontend.

- Use a **fake** to test behaviour and a **cassette** to test payload shape; do not ask either to do the other's job.
- A test file has one subject. Shared doubles live in `tests/support/` (`builders`, `scripted`, `doubles`, `http`, `cli_host`) — look there before writing another `fake_run` closure; `cli_host.ScriptedCliHost` stands in for every `which`/`subprocess` call.
- Golden failures should name the guilty render pass. Regenerate with `--update-goldens` only after looking at the diff.
- No real design files or photography in the repo; `scripts/generate_test_assets.py` generates deterministic synthetic assets.
- The browser layer runs in a normal `pytest` but skips if playwright, chromium or `src/ui/dist` is missing. Assert through observable effects (decoded PNG size, the `template.yaml` Save wrote), not internal state.
- `ETSY_LISTINGS_REQUIRE_EVERY_LAYER=1` turns those clean skips into failures; the browser and e2e jobs set it.
</important>

<important if="you are running or modifying the e2e tests, or the e2e workflow">

E2E hits the real Printify and Etsy APIs and is excluded by default (`addopts = "-m 'not e2e'"`). Printify tests need `PRINTIFY_API_TOKEN` or `ETSY_LISTINGS_ROOT` pointing at a workspace whose `.env` has it; market research tests need that workspace's Etsy app key. Tests skip before any network call when a prerequisite is missing. No live case reads state another case wrote: Phase 3 is one journey whose named milestone steps run in order on a run-unique copy, and its cleanup deletes the locked product or, with no lockfile, the one carrying that copy.

```
ETSY_LISTINGS_ROOT=/path/to/workspace uv run pytest -m e2e
E2E_REAL_AI=1 ETSY_LISTINGS_ROOT=/path/to/workspace uv run pytest -m e2e tests/e2e/test_ai_run_e2e.py # full market AI through T3 Code (workspace needs a T3 project)
ETSY_LISTINGS_ROOT=/path/to/workspace uv run pytest -m e2e tests/e2e/test_phase3_publish_e2e.py::test_the_full_cycle_from_nothing_to_a_media_complete_draft # the Phase 3 journey alone
E2E_REAL_T3=1 env -u ETSY_LISTINGS_ROOT uv run pytest -m e2e -s tests/e2e/test_custom_design_real_t3_e2e.py # a custom order's design runs through real T3 Code, fake Kie, real Real-ESRGAN (local only)
```

Agent shells on the seller's machine export `ETSY_LISTINGS_ROOT` naming the seller's **live** workspace, so a local `pytest -m e2e` there runs against the real shop and rotates the live Etsy token. Prefix every local test or `etsy-listings` command with `env -u ETSY_LISTINGS_ROOT`, and run real-API e2e only on GitHub.

`e2e.yml`'s dispatch inputs: `k` passes a `-k` filter (empty runs the whole layer); `real_printify_order` makes the custom deploy e2e place a real Printify order on hold and cancel it at once. Printify can't delete an order, so use it only when the Printify order code changes and before launch.

Before merging, run it on GitHub Actions, not locally: once CI is green and the branch is up to date with `main`, `gh workflow run e2e --ref <branch>`. A dispatched run is not attached to the PR, so a PR watch never sees it finish. Wait on it directly instead, which this repo allows whatever host guidance says about `gh --watch`: take the run ID from the URL the command prints, run `gh run watch <id> --exit-status` as a background command, and merge when it exits 0. Run one e2e workflow at a time: Etsy rotates the refresh token on every use, so two concurrent runs race and the loser fails with `invalid_grant`. If CI's Etsy sign-in goes stale (refresh tokens rotate on use), run `etsy-listings auth etsy` locally and update the `ETSY_TOKENS_JSON` secret.
</important>

<important if="you are adding code that changes test coverage, or a coverage gate fails">

`uv run poe check` fails under 85% **branch** coverage (`fail_under` in `pyproject.toml`); the frontend has the same floor via `npm run test:coverage`. Write the test — never lower the threshold or add `# pragma: no cover` (only genuinely unreachable code like `__main__` guards, already configured). `poe check` runs `npm run format` (writes); CI runs `format:check`. `poe check` skips the frontend gate when `npm` is absent.
</important>

<important if="you are writing or editing code comments or docstrings">

A comment says what the code cannot. Write one only for:

- an external constraint: Etsy, Printify or library behaviour, the OS, cygwin, a shell or a browser;
- a hazard: lock or thread ordering, a race, data loss, a security boundary;
- a non-obvious numeric or geometric convention.

Say everything else in code: a name, an extracted function or constant, a stronger type, an assertion, a test.

- A function that must run with a lock held is named `*_locked`, never documented "caller holds the lock". `tests/test_lock_naming.py` checks each call is inside a `with` on a lock or condition, or in another `*_locked` function. Comment only a lock order whose reason is not obvious.

- Decision rationale lives in ADRs and [docs/architecture.md](docs/architecture.md). Cite `ADR-NNNN` only where the reader needs the pointer at that spot.
- Describe the code as it is. History ("used to", "no longer", "for now") and plan, PR, phase, decision or `docs/history/` ids stay out of code.
- A comment that defends a workaround is a reason to fix the design, not to keep the comment.
- Consumer-facing text stays, accurate and short: Typer command and option docstrings and `help=` strings (they are `--help`), FastAPI route and model docstrings (they are OpenAPI), lint suppression reasons.
- In a package `__init__.py`, `__all__` is the export list. The docstring states the package's purpose, and what it withholds only where no Import Linter contract already enforces that, with no hand-kept module index. A module docstring is one purpose sentence, plus at most one sentence for an external constraint or hazard the whole module carries.
- When you change code, update or delete the comments it touches. A stale comment is a defect.
</important>

<important if="you are editing code, or the lint hook reports findings after an edit">

[`scripts/agent_lint.py`](scripts/agent_lint.py) runs after every edit and every shell command you run in Claude, Grok or Codex ([static analysis spec](docs/features/static-analysis-20261031/spec.md), S06). After a shell command it checks each source file whose content changed since its last check, so a `sed`, a script or a formatter is checked like an edit; a read-only command (by `scripts/agent_lint_rules.txt`) costs about 0.1s. It applies safe fixes to the changed files, then reports what is left (ruff, complexipy, mypy through a warm dmypy daemon, ESLint); exit 2 means its stderr lists findings you must deal with before moving on, even when they arrive after a shell command rather than an edit. mypy findings appear only once the daemon has finished its first check, about 30s into a session. The `.githooks/pre-commit` hook runs the same checks, except mypy, on what you stage and refuses the commit on a finding: fix it and commit again.

- Fix the finding. Do not suppress it to make the hook pass.
- A suppression you add must say why: `# noqa: E501 -- <reason>`, `// eslint-disable-next-line <rule> -- <reason>`, and for mypy, which rejects text after the code, `# type: ignore[code]  # -- <reason>` (S07). The hook rejects one without a reason.
- Never loosen a threshold or rule configuration to pass a check (S02).
- Every Python function, tests included, stays under the complexity limits: cognitive complexity 10 (complexipy), cyclomatic 8 (`C901`), 12 branches, 50 statements, 6 returns. Over a limit, split the function: extract named helpers, use guard clauses or a dispatch table. Frontend functions have the same cognitive limit (sonarjs).
- `uv run poe check` and CI run the whole-program checks the hook does not.
- Codex runs the hook only after its definitions are trusted in `/hooks` (spec S06). Changing `.codex/hooks.json` makes them untrusted again.
</important>

<important if="you are changing CI workflows or the poe tasks in pyproject.toml">

[ci.yml](.github/workflows/ci.yml): PRs, pushes to `main` and manual runs run `poe lint` (format-check, ruff, mypy, `lint-imports`, complexipy, Vulture, jscpd) once in the `quality` job, `poe test-ci` (`pytest -m "not browser and not e2e"` under the coverage floor) on ubuntu and the same selection without coverage (`poe test-ci-nocov`, with Defender's real-time scanning off on that throwaway runner) on windows, split across three jobs by `--shard i/3` (`tests/support/shards.py`; the `windows` gate job carries the required `python (windows-latest)` check), plus the frontend gate. A separate `pytest -m browser` job runs alongside them on all three triggers, and the jobs that need the built SPA restore `src/ui/dist` from a cache keyed on `src/ui`'s files; the opt-in `capture` style snapshot and `speed` check are deselected unless `-m` names them (`tests/conftest.py`), so neither CI nor `poe check` runs them. These jobs use no real shop APIs. [e2e.yml](.github/workflows/e2e.yml): `pytest -m e2e`, on push to `main` or manually. Windows is in the matrix because goldens were generated there; ubuntu proves the OpenCV/Pillow pins produce the same bytes. CI calls the poe tasks defined in `pyproject.toml` rather than listing commands, so a check is changed in one place; the frontend job, which has no Python, runs the npm scripts `poe frontend` runs (`tests/test_ci_selection.py` compares them). The poe test tasks run under pytest-xdist (`-n auto --dist worksteal`), so a test must not share mutable state with another file's: use `tmp_path` and a free port, as the shared fixtures do. A one-file `uv run pytest` stays serial.
</important>

<important if="you are measuring or reducing code size">

Count code, not physical lines: comments and docstrings inflate the line count. Extracting a shared abstraction is usually LOC-neutral (the props type or protocol costs what the duplication did); judge by whether there is now one place to change the thing.
</important>

<important if="you are editing docs/history/prd.md, docs/history/implementation-plan.md or other docs">

Docs are prose with tables, not bullet soup. State a decision, then the reason it beat the alternative — rationale is what stops a decision being silently reversed. No filler, no hedging, no restating the obvious.
</important>
