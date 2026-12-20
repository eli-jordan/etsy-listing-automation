# The CLI

`etsy-listings` is the seller's terminal tool: `setup` creates a workspace, `auth` stores and checks credentials, `new` creates a listing, `plan` and `apply` show and make the changes a listing needs (renders, Printify, Etsy), `unlock` clears a stuck Printify product, `ui` serves the web app, `backup` runs the workspace's restic backup, `marigold` installs the template-preparation worker, `design` is the design agent's client for a running app, `simulator` serves a buyer simulator, and `perf-dashboard` charts the app's timings.

## Sub-features

- `cli-plan` reports what apply would change for one listing or `--all`, with blocked stages and drift warnings.
- `cli-apply` renders mockups locally and reports what it could not do.
- `cli-auth-check` reports which credentials are present without prompting (`auth --check`).
- `cli-unlock` refuses when there is no Printify product on record.
- `cli-new` creates a listing interactively from a design, garment, provider, template set and pricing plan, refusing a name that already exists.
- `cli-setup` creates or completes a workspace interactively, copying the default buyer and follow-up messages into `common-copy/`.
- `cli-backup` reports backup status and refuses to set up without a `backup:` block.
- `cli-marigold` reports whether the worker is installed.
- `cli-design` reads a design run's context, checks or adds versions, and ends a turn (`finish`) or opens a seller session (`session`) through the running app.
- `cli-ui` serves the app in the foreground.
- `cli-simulator` serves a buyer simulator (fake Etsy and Printify) on its own copy of the workspace, on port 8100.
- `cli-perf-dashboard` downloads Grafana and serves charts of the app's timings on port 3300.

## How to get to it (user POV)

- Run `etsy-listings <command>` in a terminal inside the workspace, or with `--root <workspace>`.
- Run `etsy-listings --help` or `etsy-listings <command> --help`.

## Driving it with verify.py

Preconditions:

- A launched run. `verify.py cli` runs the command in the run's workspace with `ETSY_LISTINGS_ROOT` set to it and `ETSY_LISTINGS_SERVER` set to the run's app, with no vendor secrets and the run's own home. A `--fake` run's PATH has no AI, T3 or restic CLI; a real run's PATH keeps `t3`.
- Put `--run` and `--stdin` before `--`; everything after `--` goes to `etsy-listings`.
- Run `setup` last: it writes into the workspace even when cancelled.
- Run these steps before [admin-shop](./admin-shop.md)'s currency change and [admin-backup](./admin-backup.md)'s setup in the same run (see Gotchas).

- **Help.** Run `verify.py cli help --run NAME -- --help`. Exit 0; stdout lists `setup`, `plan`, `apply`, `unlock`, `new`, `ui`, `marigold`, `backup`, `design`, `auth`, `simulator` and `perf-dashboard`.
- **Simulator and perf dashboard.** `verify.py cli sim-help --run NAME -- simulator --help` shows `--port` `[default: 8100]` and `--workspace`; `verify.py cli perf-help --run NAME -- perf-dashboard --help` shows `--port` `[default: 3300]`. Both exit 0.
- **Plan.** Run `verify.py cli plan-all --run NAME -- plan --all`. Exit 0. For `take-a-hike-classic`, stdout says it `will not be uploaded to Printify: no Printify shop is configured for this workspace` and plans `+ render (no previous render)`. For `take-a-hike` (custom, no samples), render is blocked (`Mockup photos print a sample's proof, and this listing has none yet.`) and every Etsy stage is blocked; its summary reads `0 to run, 0 to change, 7 blocked, 0 drift warning(s)`.
- **Plan errors.** Run `verify.py cli plan-none --run NAME -- plan`. Exit 1 with `pass a listing name or --all`. `-- plan nope` exits 1 with `nope: …\listings\nope\listing.yaml: listing file not found`.
- **Apply.** Run `verify.py cli apply-classic --run NAME -- apply take-a-hike-classic`. Exit 0; stdout reads `rendered flat-lay-01/<colour>` for black, blue-jean, ivory and moss, and `.cache/renders/take-a-hike-classic/flat-lay-01/black.png` exists in the run's workspace.
- **Auth check.** Run `verify.py cli auth-check --run NAME -- auth --check`. Exit 0; it lists the missing credentials and writes nothing.
- **Unlock.** Run `verify.py cli unlock --run NAME -- unlock take-a-hike-classic`. Exit 1 with `no Printify product on record -- nothing to unlock`.
- **Backup and Marigold.** Run `verify.py cli backup-status --run NAME -- backup status`: exit 0 with `Backups are off: … has no backup: block.` (`-- backup init` exits 1 with the same reason). Run `verify.py cli marigold --run NAME -- marigold status`: exit 0 with `Run etsy-listings marigold setup to install the native worker.`
- **New.** Run `verify.py cli new-taken --run NAME -- new take-a-hike`. It stops with `a listing already exists at …`. A fresh name goes on to the prompts.
- **Design.** Run `verify.py cli design-help --run NAME -- design --help`: it lists 13 commands, `context`, `check`, `add-version`, `log`, `print-file`, `photo-crop`, `finish`, `generate`, `edit`, `pick`, `reclassify`, `session` and `reading`, and `-- design context --help` shows `--server`. After a design run exists (for example after [order tools](./order-tools.md)), run `verify.py cli design-context --run NAME -- design context 4271093384-1`. It prints the run's context as JSON from the run's app.
- **Setup (last).** In a `--fake` run only, with a blank answers file: `verify.py cli setup --stdin blank.txt --run NAME -- setup`. It prints three prompt warnings, seven lines `copied the default buyer message to common-copy/buyer_messages/default-<kind>.md`, four lines `copied the default follow-up message to common-copy/follow_up_messages/<kind>.md` (`ship-by-extended`, `shipped`, `delivered`, `review-request`) and `added the Polaroid graphic component as graphic-components\polaroid.yaml`, then `cancelled` with exit 1. The copied files are left in the workspace.
- **Proof.** Each transcript in `evidence/cli/` holds the command, environment, exit code and output; read back any file a command wrote.

## Gotchas

- **`design` defaults to the live app.** Every `design` command takes `--server`, which defaults to `localhost:8000`, the seller's live app. `verify.py cli` sets `ETSY_LISTINGS_SERVER` to the run's app, and a real run's briefs pass `--server` with the run's URL; never run `etsy-listings design` any other way.
- Proven live on 2026-12-03: help, `plan --all`, `plan` (no name), `apply take-a-hike-classic`, `auth --check`, `unlock`, `backup status`, `marigold status` and `design context` (transcripts in the proof run's `evidence/cli/`).
- In a real run `verify.py cli` refuses `setup` and `auth` (they re-authorise the live accounts; `auth --check` only reads), `ui` and `--publish`. `new` prompts and reads the real Printify catalog. In a `--fake` run, with no credentials, `new` stops at `PRINTIFY_API_TOKEN is not set…`, and `setup` copies the default buyer and follow-up messages and the Polaroid graphic component before it stops at the token prompt.
- Admin's currency change makes `plan` and `apply` fail on every listing (`price is in NOK, but this workspace's currency is USD`), and once Admin has set up a backup in a `--fake` run, `backup status` fails with `Could not run restic at …\home\no-restic`. Run the CLI steps before both.
- `simulator` and `perf-dashboard` start long-running servers (the simulator copies the workspace; the dashboard downloads about 600 MB). Never run them from this skill; `--help` only.
- `marigold setup` and `update` download the worker and weights: `verified-unreachable` (prerequisite: Windows x64 with an NVIDIA GPU, and the seller's go-ahead to install).
- `ui` serves with the real clients and timed jobs (Etsy receipts, Printify orders, T3 design runs). Never run it from this skill; the run's app is the stand-in.
- `design add-version`, `log`, `print-file`, `photo-crop` and `finish` need a run that is still working. A real design run works for minutes; the scripted one ends its turn with `finish` in about 4s. `design session <receipt|listing>` opens a seller session and prints its run id, or the open session's id.
- `--stdin FILE` answers prompts line by line; a blank answer cancels with `cancelled` and exit 1.
- `verify.py cli` itself returns 0; the command's exit code is in the transcript and its first output line.
