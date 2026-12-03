# The CLI

`etsy-listings` is the seller's terminal tool: `setup` creates a workspace, `auth` stores and checks credentials, `new` creates a listing, `plan` and `apply` show and make the changes a listing needs (renders, Printify, Etsy), `unlock` clears a stuck Printify product, `ui` serves the web app, `backup` runs the workspace's restic backup, `marigold` installs the template-preparation worker, and `design` is the design agent's client for a running app.

## Sub-features

- `cli-plan` reports what apply would change for one listing or `--all`, with blocked stages.
- `cli-apply` renders mockups locally and reports what it could not do.
- `cli-auth-check` reports which credentials are present without prompting (`auth --check`).
- `cli-unlock` refuses when there is no Printify product on record.
- `cli-new` creates a listing interactively from a design, garment, provider, template set and pricing plan.
- `cli-setup` creates or completes a workspace interactively.
- `cli-backup` reports backup status and refuses to set up without a `backup:` block.
- `cli-marigold` reports whether the worker is installed.
- `cli-design` reads a design run's context and checks or adds versions through the running app.
- `cli-ui` serves the app in the foreground.

## How to get to it (user POV)

- Run `etsy-listings <command>` in a terminal inside the workspace, or with `--root <workspace>`.
- Run `etsy-listings --help` or `etsy-listings <command> --help`.

## Driving it with verify.py

Preconditions:

- A launched run. `verify.py cli` runs the command in the run's workspace with `ETSY_LISTINGS_ROOT` set to it and `ETSY_LISTINGS_SERVER` set to the run's app, with no vendor secrets, no AI, T3 or restic CLI on PATH, and the run's own home.

- **Help.** Run `verify.py cli help --run NAME -- --help`. Exit 0; stdout lists `auth`, `setup`, `new`, `plan`, `apply`, `unlock`, `ui`, `marigold`, `backup` and `design`.
- **Plan.** Run `verify.py cli plan-all --run NAME -- plan --all`. Exit 0. For `take-a-hike-classic`, stdout says it `will not be uploaded to Printify: no Printify shop is configured for this workspace` and plans `+ render (no previous render)`. For `take-a-hike` (custom, no samples), render is blocked (`Mockup photos print a sample's proof, and this listing has none yet.`) and every Etsy stage is blocked; it ends `0 to run, 0 to change, 7 blocked`.
- **Plan errors.** Run `verify.py cli plan-none --run NAME -- plan`. Exit 1 with `pass a listing name or --all`. `-- plan nope` exits 1 with `no such listing: nope`.
- **Apply.** Run `verify.py cli apply-classic --run NAME -- apply take-a-hike-classic`. Exit 0; `.cache/renders/take-a-hike-classic/flat-lay-01/black.png` exists in the run's workspace.
- **Auth check.** Run `verify.py cli auth-check --run NAME -- auth --check`. Exit 0; it lists the missing credentials and writes nothing.
- **Unlock.** Run `verify.py cli unlock --run NAME -- unlock take-a-hike-classic`. Exit 1 with `no Printify product on record -- nothing to unlock`.
- **Backup.** Run `verify.py cli backup-status --run NAME -- backup status`. Exit 0 with `Backups are off: … has no backup: block.` `-- backup init` exits 1 with the same reason.
- **Marigold.** Run `verify.py cli marigold --run NAME -- marigold status`. Exit 0 with `Run etsy-listings marigold setup to install the native worker.`
- **Design.** After a design run exists (for example after [order tools](./order-tools.md)), run `verify.py cli design-context --run NAME -- design context 4271093384-1`. It prints the run's context as JSON from the run's app.
- **Proof.** Each transcript in `evidence/cli/` holds the command, environment, exit code and output; read back any file a command wrote.

## Gotchas

- Proven live on 2026-12-03: help, `plan --all`, `plan` (no name), `apply take-a-hike-classic`, `auth --check`, `unlock`, `backup status`, `marigold status` and `design context` (transcripts in the proof run's `evidence/cli/`).
- `setup`, `auth` (without `--check`) and `new` prompt and then verify against real Printify and Etsy. With no credentials, `new` stops at `PRINTIFY_API_TOKEN is not set…` and `setup` stops at the token prompt. A full run is `verified-unreachable` (prerequisite: real Printify and Etsy credentials, which only the seller holds). Never feed them real tokens.
- `marigold setup` and `update` download the worker and weights: `verified-unreachable` (prerequisite: Windows x64 with an NVIDIA GPU, and the seller's go-ahead to install).
- `ui` serves with the real clients and timed jobs (Etsy receipts, Printify orders, T3 design runs). Never run it from this skill; the run's app is the stand-in.
- `design add-version`, `log`, `print-file` and `photo-crop` need a run that is still working. The scripted agent finishes in about 4s, so they answer `The run has ended…` unless timed inside that window.
- `--stdin FILE` answers prompts line by line; a blank answer cancels with `cancelled` and exit 1.
- `verify.py cli` itself returns 0; the command's exit code is in the transcript and its first output line.
