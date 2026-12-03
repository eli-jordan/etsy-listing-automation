---
name: verify-etsy-listings
description: Drive the etsy-listings app the way the seller does (web UI, the `etsy-listings` CLI, the Studio assist Chrome extension) in a throwaway workspace with every external service faked, and capture evidence. Use to prove a change works in the real app, to verify or screenshot a user-facing feature, or when a brief says to verify with this skill.
---

# Verify etsy-listings

A run is one throwaway copy of the test fixture workspace, seeded with custom orders in every status, served by the real app on a free port, and driven by a Chromium this skill starts. Every external service is a test double. Evidence lands in a folder outside the repo and survives cleanup.

`verify.py` below means this, run from the repo root in cygwin zsh:

```
env -u ETSY_LISTINGS_ROOT uv run python .claude/skills/verify-etsy-listings/scripts/verify.py
```

## Safety rules

These hold for every command, and the scripts enforce them:

- **Never the live workspace.** Agent shells export `ETSY_LISTINGS_ROOT` pointing at the seller's live workspace (`C:\Users\Admin\naturally-inked-studio-workspace`). `verify.py` refuses to run while it is set, so every command starts with `env -u ETSY_LISTINGS_ROOT`. The app and the CLI get an explicit throwaway root, and a root outside the runs folder, or equal to the live workspace, is refused.
- **Never ports 8000 or 9000.** Those are the seller's live app and the orchestrator's test server. The run binds a free port, and the extension's built-in `localhost:8000` App URL is rewritten to the run's URL before Chromium loads it. The launch refuses if any trace of it is left.
- **No real external services.** The server uses the browser tests' doubles (`scripts/serve.py` lists them): fake Etsy and Printify clients, a chain AI provider, a scripted T3 design agent, in-memory restic and a fake Marigold runtime. Children get no vendor secrets (`ETSY_*`, `PRINTIFY_*`, `KIE_*`, `KITTL_*`, `T3_*`), a PATH with no AI, T3 or restic CLI, and a home folder of their own, so `~/.etsy-listings` is never read or written. Chromium resolves every etsy.com and etsystatic.com host to nothing, and journeys answer Etsy pages with a local placeholder or a synthetic fixture.
- **Kill by PID only.** Other agents and the seller run node, python and uvicorn here. Cleanup stops the PIDs the run recorded, as process trees, and nothing else.

A feature that only works against a real service is driven up to that boundary. Its feature file names the boundary under Gotchas.

## Launch

```
verify.py launch [--run NAME] [--extension]
```

It goes through these steps in order:

1. It rebuilds `src/ui/dist` when it is missing or older than `src/ui`, and stamps the build.
2. It copies `tests/fixtures/workspace` to `<runs>/<run>/workspace` and seeds it (`scripts/seed.py`). [features/README.md](features/README.md) lists the seed.
3. With `--extension`, it builds Studio assist into `<runs>/<run>/extension` and points the build at the run's app.
4. It starts the server detached, waits until `/api/health` names the throwaway workspace and `/api/listings` lists both seeded listings, then starts headless Chromium with a DevTools port.

`<runs>` is Python's temp folder plus `verify-etsy-listings`; under cygwin that is `C:\cygwin64\tmp\verify-etsy-listings`. Launch prints the app URL, workspace, evidence folder and PIDs, ending with `export VERIFY_RUN=<run>`. Later commands act on `--run NAME`, else `$VERIFY_RUN`, else the newest live run. Shell state does not carry between agent tool calls, so pass `--run` each time. A launch that fails cleans up what it started.

Two runs can live side by side: each has its own port, workspace, profile and home.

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
- with `--extension`, the app serves the loaded build's version.

Exit 0 means the run is worth driving. A failed build check means the checkout changed under the run: clean up and launch again.

## Drive

**Browser steps** act on one persistent page, one user action or observation per command, each appended to `evidence/steps.log` with its result:

```
verify.py browser goto /orders/4271093384 --run NAME
verify.py browser click --role button --name "Refine design" --within region "Next step" --run NAME
verify.py browser fill --label "Notes for the agent" --fill "Make his ears bigger" --run NAME
verify.py browser wait --role status --name "Design agent working" --run NAME
verify.py browser select --label Kind --option "Custom designs" --run NAME
verify.py browser wait --text "Saving" --gone --run NAME
verify.py browser upload --label "Design files" --file C:/path/a.png --run NAME
verify.py browser press Escape --run NAME
verify.py browser text --role region --name "Next step" --run NAME
verify.py browser snapshot pick-a-proof --run NAME
verify.py browser screenshot pick-a-proof [--full] --run NAME
```

Name elements by ARIA role and accessible name (`--role`, `--name`, `--exact`, `--within ROLE NAME`), or by `--label` or `--text`. The feature files give the handles; they match `tests/browser/`.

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
- `j.order(receipt)` and `j.listing(name)`: read-only views of `order.json` and `listing.yaml`.
- `with j.phone(landscape=False) as page`: a touch phone context. `j.swipe` is `tests.support.mobile.swipe`.
- `j.etsy_fixture(context, url, file)`: answers one Etsy URL with a synthetic fixture.
- `j.etsy_requests`: every Etsy request the journey blocked.

A failing journey writes `failure.png` and `failure.txt` and exits 1. Three journeys ship in `journeys/` as worked examples: `order_pick_a_proof.py` (actions), `order_statuses.py` (a read-only sweep of every order) and `extension_panel.py` (needs `--extension`).

**The CLI** runs `etsy-listings` in the run's workspace, with a transcript:

```
verify.py cli plan-all --run NAME -- plan --all
verify.py cli design-context --run NAME -- design context 4271093384-1
verify.py cli backup-init --stdin answers.txt --run NAME -- backup init
```

The child gets `ETSY_LISTINGS_ROOT` set to the throwaway workspace, `ETSY_LISTINGS_SERVER` set to the run's app, the run's home, no vendor secrets and the stripped PATH. The transcript (`evidence/cli/<name>.txt`) records the command, environment, exit code, stdout and stderr.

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
- **A second view of side effects.** Read back the file the app wrote: `order.json`, `events.jsonl`, `listing.yaml`, `template.yaml`, `settings.yaml`, `shop.yaml`, the rendered PNG. `j.order` and `j.listing` do this.
- **Report the entry point you used.** A path you could not reach is reported unreachable, with the attempt and the missing precondition, never as verified through another path.
- **Name the double.** The doubles stand where a production boundary already isolates the external system. Say which double answered, for example "the scripted T3 agent saved v3".

## Cleanup

```
verify.py cleanup --run NAME
```

Cleanup stops Chromium, the server and its launcher by their recorded PIDs, as trees. It removes the workspace, home, profile and extension build, and keeps `evidence/` (plus `state.json`, marked stopped). It ends by listing the evidence it kept. Run it after every failed iteration too, and check that the evidence folder still holds your proof.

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
| `runs.py`, `processes.py` | Run state, guards, PID handling |

Changing the seed or the doubles changes what every feature file assumes, so update [features/README.md](features/README.md) in the same change. When the app changes, `/maintain-verification-skill` re-checks this map against it.
