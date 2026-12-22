---
name: verify-etsy-listings
description: Drive the etsy-listings app the way the seller does (web UI, the `etsy-listings` CLI, the Listings Chrome extension) in a throwaway workspace against the real shop, T3 Code, Kittl, Kie and Marigold behind guards (or every service faked with --fake), and capture evidence. The seller starts it with /verify-etsy-listings to prove a change works in the real app, or to verify or screenshot a user-facing feature.
disable-model-invocation: true
---

# Verify etsy-listings

A run is one throwaway copy of the test fixture workspace, seeded with custom orders in every status, served by the real app on a free port, and driven by a Chromium this skill starts. By default a run is **real**: it deploys Etsy drafts to the seller's real shop through real Printify products, runs real T3 Code design runs that spend real Kittl and Kie credit, and prepares templates with the real Marigold worker, all behind guards. `launch --fake` puts a test double behind every service instead. Evidence lands in a folder outside the repo and survives cleanup.

`verify.py` below means this, run from the repo root in cygwin zsh:

```
env -u ETSY_LISTINGS_ROOT uv run python .claude/skills/verify-etsy-listings/scripts/verify.py
```

## Safety rules

These hold for every command, and the scripts enforce them:

- **Never the live workspace.** Agent shells export `ETSY_LISTINGS_ROOT` pointing at the seller's live workspace (`C:\Users\Admin\naturally-inked-studio-workspace`). `verify.py` refuses to run while it is set, so every command starts with `env -u ETSY_LISTINGS_ROOT`. The app and the CLI get an explicit throwaway root, and a root outside the runs folder, or equal to the live workspace, is refused. A real run only *reads* the live workspace: it copies `shop.yaml`, `.env`, `garment-profiles/`, `pricing-plans/` and the Etsy sign-in into the throwaway copy.
- **The live Etsy sign-in is never refreshed or rewritten.** Etsy rotates the refresh token on every use, so a refresh would log the live app out. When the copied access token goes stale, the run copies the live file again, picking up the live app's own refresh. If that is stale too, Etsy calls fail with a message to open the live app's Admin page (which refreshes it). Doctor shows the token's expiry.
- **Etsy drafts only, no buyers, no messages, no orders.** `scripts/real.py` wraps every real client:
  - refused: setting an Etsy listing active (so `Publish on Etsy` and `apply --publish` fail), any write to an Etsy receipt, reading a real buyer's receipt (Sync takes in nothing; a seeded order's receipt is made up with a test recipient), creating a Printify order (refused like a Printify 403, so the order shows blocked with the reason), and deleting anything the run did not create;
  - the order client has no call that sends an order to production, and no journey drives printify.com, so nothing is approved;
  - no message reaches a buyer: approving a message only puts it in the app's outbox, only the run's own extension (`--extension`) claims it, and its Etsy pages resolve to nothing, so it fails and retries. The extension only ever runs on synthetic pages: real Etsy conversations carry buyers' personal data, so they stay out of scope;
  - `verify.py cli` refuses `setup` and `auth` (they re-authorise the live accounts; `auth --check` only reads), `ui` and `--publish`.
- **A spend cap.** Design runs stop starting once the run's Kittl and Kie ledgers reach $1.00, and each design run's own budget is $0.50.
- **One real run at a time** (`<runs>/real.lock`): two would share the shop and the sign-in.
- **Never ports 8000 or 9000.** Those are the seller's live app and the orchestrator's test server. The run binds a free port, and the extension's built-in `localhost:8000` App URL is rewritten to the run's URL before Chromium loads it. The launch refuses if any trace of it is left.
- **Cleanup removes what the run made.** It cancels any Printify order in the run's ledger, deletes the run's Printify products, deletes its Etsy listings only if they are still drafts (a listing Etsy no longer has counts as gone), archives the Printify uploads the run recorded (`POST /v1/uploads/{id}/archive.json`), and removes its T3 project. `evidence/real-ledger.jsonl` and `evidence/real-cleanup.txt` record each one; a `BY HAND` line needs the seller. Nothing the run did not record is touched.
- **Kill by PID only.** Other agents and the seller run node, python and uvicorn here. Cleanup stops the PIDs the run recorded, as process trees, and nothing else.

What still uses a test double in a real run: only Etsy pages in the browser (Chromium resolves every Etsy host to nothing; journeys answer them with a placeholder or a synthetic fixture). A real run's server keeps the seller's home and PATH, so the AI CLIs, `t3` and the Marigold worker find their sign-ins and installs; the app's own user state (backup history, the extension folder) is pointed into the run, and CLI children get the run's own home. A `--fake` run uses `scripts/serve.py`'s doubles for everything, strips vendor secrets from children, and answers T3 with a scripted `t3`: one thread per order and one per custom listing's samples, where each job the app sends is a turn that saves a placeholder version (or the samples' proofs) about 4s later and ends with `design finish`. Admin's T3 setup still finds no `t3` there.

**Which features touch real services in a real run:**

| Feature | Real service | What it does there | Journey |
|---|---|---|---|
| [deploy](features/deploy.md), [listings](features/listings.md) Deploy changes, [cli](features/cli.md) `plan`/`apply` | Printify, Etsy | Creates a Printify product and an Etsy **draft**; both deleted at cleanup | `real_deploy_draft.py` |
| [deploy](features/deploy.md) deleted on Etsy | Etsy | Deletes the run's own draft through the API, then Create it again and Unlink | `real_deleted_on_etsy.py` |
| [listings](features/listings.md) Mark for deletion, [editor-design](features/editor-design.md) lock | Printify (lock) | On the run's deployed listing; marking and undo stay local | `real_lock_and_mark.py` |
| [admin-shop](features/admin-shop.md) | Etsy, Printify | Reads the connected shops and lookups (read-only) | |
| [editor-details-ai](features/editor-details-ai.md) AI Mode, similar listings | Codex, Claude, Grok; Etsy market | The signed-in CLIs write suggestions into the run; market reads only | `real_ai_mode.py` |
| [admin-settings](features/admin-settings.md) T3 project setup | T3 Code | Set up the run's own project, then Ready | `real_t3_setup.py` (run first) |
| [order-tools](features/order-tools.md) design editor, [order-statuses](features/order-statuses.md) Make it anyway and Retry, [editor-customisation](features/editor-customisation.md) Generate | T3 Code, Kittl, Kie | Real design runs in the run's own T3 project, at most two images each, under the spend cap. Each order's jobs are turns in that order's one thread, and every Generate is a turn in the listing's samples thread; each brief names the run's app with `--server` | `real_design_run.py` |
| [order-tools](features/order-tools.md) print-file actions | Printify, T3 Code | Supply and Print anyway upload the print file for real, then the order guard refuses the create; Fix with an agent sends a print-file job into the order's thread | `real_print_file.py` |
| [mockup-templates](features/mockup-templates.md) Marigold Prepare | Marigold worker | Real preparation on the seller's installed worker | `real_marigold.py` |
| [admin-backup](features/admin-backup.md) | restic | A real backup into `<run>/backup-repo` and a restore into `<run>/restore-check`, both removed at cleanup | `real_backup.py` |
| [custom-orders](features/custom-orders.md) Sync | none | The run's server takes in no receipts, so Sync shows the alert `This server doesn't sync orders.` and no real buyer's order enters a run | |

A feature that would go further than the guards allow is driven up to that boundary. Its feature file names the boundary under Gotchas.

## Launch

```
verify.py launch [--run NAME] [--extension] [--fake]
```

It goes through these steps in order:

1. It rebuilds `src/ui/dist` when it is missing or older than `src/ui`, and stamps the build.
2. It copies `tests/fixtures/workspace` to `<runs>/<run>/workspace` and seeds it (`scripts/seed.py`). [features/README.md](features/README.md) lists the seed.
3. A real run takes the run lock, copies the live config and sign-in, gives `take-a-hike-classic` a print-size synthetic design and `take-a-hike` a print-size sample (`s1`, "Biscuit", answered with a pet photo and a name) so both can deploy as drafts and a real Generate has a subject, and adds a T3 project titled `verify-etsy-listings <run> (safe to remove)`.
4. With `--extension`, it builds the Listings extension into `<runs>/<run>/extension` and points the build at the run's app.
5. It starts the server detached and waits until `/api/health` names the throwaway workspace and `/api/listings` lists both seeded listings, then starts headless Chromium with a DevTools port. A real run leaves its T3 project for Admin's Set up: run `journeys/real_t3_setup.py` before any journey that starts a design run (the others call it when needed).

`<runs>` is Python's temp folder plus `verify-etsy-listings`; under cygwin that is `C:\cygwin64\tmp\verify-etsy-listings`. Launch prints the app URL, workspace, evidence folder and PIDs, ending with `export VERIFY_RUN=<run>`. Later commands act on `--run NAME`, else `$VERIFY_RUN`, else the newest live run. Shell state does not carry between agent tool calls, so pass `--run` each time. A launch that fails cleans up what it started.

One real run and any number of `--fake` runs can live side by side: each has its own port, workspace, profile and home.

## Doctor

```
verify.py doctor --run NAME
```

Doctor is read-only. Run it before the first drive, after any failed drive, and whenever something looks off. It checks:

- the run is live;
- the workspace is the throwaway copy;
- the server PID is up and is the process listening on the port;
- `/api/health` answers for this workspace;
- the `src/ui` source stamp equals the dist stamp and the build the run served;
- Chromium answers on its DevTools port;
- with `--extension`, the app serves the loaded build's version;
- in a real run, the run holds the real-run lock, the live sign-in shows its expiry (stale means Etsy calls fail), and the spend so far is under the cap.

Exit 0 means the run is worth driving. A failed build check means the checkout changed under the run: clean up and launch again.

## Drive

**Browser steps** act on one persistent page, one user action or observation per command, each appended to `evidence/steps.log` with its result:

```
verify.py browser goto /orders/4271093384 --run NAME
verify.py browser click --role button --name "Refine design" --within region "Next step" --run NAME
verify.py browser fill --label "Notes for the agent" --fill "Make his ears bigger" --run NAME
verify.py browser wait --role status --name "Design agent working" --run NAME
verify.py browser select --label Renewal --exact --option Automatic --run NAME
verify.py browser wait --text "Saving" --gone --run NAME
verify.py browser upload --label "Design files" --file C:/path/a.png --run NAME
verify.py browser press Escape --run NAME
verify.py browser text --role region --name "Next step" --run NAME
verify.py browser snapshot pick-a-proof --run NAME
verify.py browser screenshot pick-a-proof [--full] --run NAME
```

Name elements by ARIA role and accessible name (`--role`, `--name`, `--exact`, `--within ROLE NAME`), or by `--label`, `--text` or `--css`. The feature files give the handles; they match `tests/browser/`.

`browser select` focuses the select before choosing, so a select that saves when it loses focus saves on the next `verify.py browser press Tab`.

**Journeys** are Python files for multi-step paths, phones and the extension. A journey defines `run(j)`:

```
verify.py journey .claude/skills/verify-etsy-listings/journeys/order_pick_a_proof.py --run NAME
```

`j` (`scripts/journey_kit.py`) gives you the following:

- `j.page`: the run's desktop page.
- `j.goto(path)` and `j.url(path)`.
- `j.check(cond, msg)` and `j.wait_until(fn, msg)`.
- `j.shot(name)` and `j.snap(name)`: a screenshot and an ARIA snapshot.
- `j.note(text)`.
- `j.order(receipt)`: a read-only view of the order's custom part from `.state/state.db`.
- `j.conversation(receipt)`: the receipt's stored conversation entries (messages, readings), read-only.
- `j.outbox(receipt)`: the message the seller approved for the order (`state`, `kind`, `text`, `attempts`, `error`) until it is read back, else None.
- `j.listing(name)`: a read-only view of `listing.yaml`.
- `with j.phone(landscape=False) as page`: a touch phone context. `j.swipe` is `tests.support.mobile.swipe`.
- `j.etsy_fixture(context, url, file)`: answers one Etsy URL with a synthetic fixture.
- `j.etsy_requests`: every Etsy request the journey blocked.

A failing journey writes `failure.png` and `failure.txt` and exits 1. The journeys in `journeys/` are worked examples: `order_pick_a_proof.py` (actions), `order_statuses.py` (a read-only sweep of every order) and `extension_panel.py` (needs `--extension`) run in either mode; the `real_*.py` journeys need a real run and are listed in the table above. They share one browser page, so run them one at a time.

**The CLI** runs `etsy-listings` in the run's workspace, with a transcript:

```
verify.py cli plan-all --run NAME -- plan --all
verify.py cli design-context --run NAME -- design context 4271093384-1
verify.py cli backup-init --stdin answers.txt --run NAME -- backup init
```

Everything after `--` goes to `etsy-listings`. `verify.py`'s own options (`--run`, `--stdin`) go before `--`; after it they would be passed to `etsy-listings`.

The child gets `ETSY_LISTINGS_ROOT` set to the throwaway workspace, `ETSY_LISTINGS_SERVER` set to the run's app, the run's home and a stripped PATH. In a real run it reads the copied `.env`, runs behind the same guards and sign-in rule as the server (`scripts/cli_entry.py`), and refuses `--publish` and `ui`. The transcript (`evidence/cli/<name>.txt`) records the command, environment, exit code, stdout and stderr.

## Evidence

Everything goes to `<runs>/<run>/evidence/`:

- `launch.txt`;
- `steps.log` and step snapshots or screenshots;
- `<journey>/` with `journey.log`, PNGs, `*.aria.yml` and any failure files;
- `cli/*.txt`;
- `server.log`, copied in at cleanup.

A proof meets these standards:

- **The real user path.** Click what the seller clicks. Never call `/api/...` or a seeder to make the state change you are proving.
- **The action and the result.** Capture the state before, the action, and the state after, not only the final screen.
- **A second view of side effects.** Read back what the app stored: the order record (`j.order`), the conversation (`j.conversation`), `listing.yaml`, `template.yaml`, `settings.yaml`, `shop.yaml`, the rendered PNG. `j.order`, `j.conversation` and `j.listing` do this.
- **Report the entry point you used.** A path you could not reach is reported unreachable, with the attempt and the missing precondition, never as verified through another path.
- **Name what answered.** Say whether a real service or a double answered, for example "the real T3 design run saved v3 for $0.04" or "the scripted T3 agent saved v3". For a real deploy, record the Printify product and Etsy draft ids and the cleanup lines that removed them.

## Cleanup

```
verify.py cleanup --run NAME
```

Cleanup stops Chromium, the server and its launcher by their recorded PIDs, as trees. A real run's teardown then runs (above). It removes the workspace, home, profile, extension build, backup repository and restore folder, and keeps `evidence/` (plus `state.json`, marked stopped). It ends by listing the evidence it kept. Run it after every failed iteration too, and check that the evidence folder still holds your proof. For a run cleaned up before upload archiving existed, `verify.py archive-uploads --run NAME` archives the uploads its ledger records (with the live workspace's Printify token, read only).

## Helpers

All of these live in `scripts/`. Run only `verify.py`; the rest are its modules:

| File | Role |
|---|---|
| `verify.py` | The commands above (`--help` on each) |
| `commands.py` | Launch, doctor, cleanup, CLI transcripts |
| `seed.py` | The throwaway workspace and its receipts table |
| `serve.py` | The server process and the doubles it wires in |
| `browser.py`, `steps.py` | Chromium over DevTools, browser steps |
| `journey_kit.py` | The `j` a journey gets |
| `real.py`, `cli_entry.py`, `real_steps.py` | Real mode: live config copy, the never-refresh sign-in, the guards, the spend cap, teardown; the real journeys' shared steps |
| `runs.py`, `processes.py` | Run state, guards, PID handling |

Changing the seed or the doubles changes what every feature file assumes, so update [features/README.md](features/README.md) in the same change. When the app changes, `/maintain-verification-skill` re-checks this map against it.
