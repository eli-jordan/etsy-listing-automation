# Architecture

This is the living description of module boundaries, data flow and invariants.
Feature requirements live in the [documentation index](README.md#features);
decision rationale lives in [ADRs](adr/README.md). The
[original PRD and plan](README.md#history) are retained as historical snapshots.

Last audited against the implementation on 2026-10-02, after the
[module-structure restructure](features/module-structure-20260930/spec.md)
(ADR-0052). The 2026-09-30 [audit report](research/architecture-audit-20260930.html)
records the evidence behind the finding ids (F02, F04, …) cited below; the
invariants describe intended contracts and name the known gaps rather than
claiming every caller already obeys them.

Module paths in this document are relative to `src/etsy_listings/` unless they
start with `src/`, `tests/`, `scripts/` or `docs/`.

The [Marigold design](features/marigold-20261001/plan.md) is being implemented
in stages under ADR-0054. Renderer configuration and recoverable calibration
storage, the explicit native worker, pure numerical preparation, durable map
publication and CPU composition are implemented. Queue, editor and deployment
integration remain later stages. Existing application rendering still refuses
Marigold with a preparation explanation until those callers acquire maps.

## Runtime and dependencies

The application is a synchronous Python 3.12+ backend with a FastAPI server, a
Typer CLI and a React/TypeScript SPA, shipped as one Python distribution.
`pyproject.toml` declares runtime dependencies and `uv.lock` records the Python
resolution; `src/ui/package.json` and `package-lock.json` do the same for Node.
Versions here describe this checkout, not the latest vendor releases.

| Area | Dependencies and current role |
|---|---|
| CLI and documents | Typer (locked 0.27.2, Click 8.5.0 transitively), pydantic v2 (2.13.5), pydantic-settings and PyYAML; questionary is used only through `cli/prompts.py` with a plain-input fallback |
| HTTP clients | httpx (0.28.1); vendor protocols and shared retry policy, without vendor SDKs |
| Images | `opencv-python-headless==4.10.0.84`, `pillow==10.4.0`, and NumPy (locked 2.5.2, currently supplied transitively by OpenCV); pure numerical passes plus explicit I/O/cache adapters |
| In-process caches | cachetools (`>=7,<8`, locked 7.2.8) supplies the size-accounted LRU eviction behind `core/bounded_cache.py`, which adds the lock and the oversize rule; `types-cachetools` types it for strict mypy |
| Videos | PyAV (`av>=15`, locked 18.1.0) probes streams, dimensions and duration; the tool uploads original video bytes rather than encoding them |
| Web server | FastAPI (0.141.1), python-multipart and uvicorn; `ui` runs the application under uvicorn in the foreground and the user opens the printed URL in any browser |
| Frontend | React/React DOM 19, React Router 7, Phosphor icons and openapi-fetch; TypeScript 5 and Vite 8 build the SPA; openapi-typescript generates `src/ui/src/api/schema.ts` from `docs/openapi.json` (ADR-0011) |
| Layer descriptions | `src/ui/src/layers/core/` owns references, resolution, document operations, seed components and drawing descriptions; its imperative builder accepts Konva 10.14.0 from the caller |
| Layer renderer | Node 24.24.0 (pinned, installed per user) runs `src/ui/renderer/main.ts`, built to `dist-renderer/render.mjs`, on Konva 10.14.0 and @napi-rs/canvas 1.2.1; Pillow encodes its PNGs |
| Development | uv/hatchling, ruff, strict mypy, Import Linter, pytest/pytest-cov, Playwright; frontend ESLint, Prettier, Vitest, Testing Library and V8 coverage; marver is a design dependency |
| AI processes | A running T3 Code and its `t3` CLI, invoked behind `AiProvider`: each AI task is a T3 thread on a provider and model T3 Code offers |

`npm run build` also generates `core/layers/layers-schema.json` from the TypeScript attribute model.
The JSON ships as Python package data; the schema freshness test compares it with the source model.
The shared core has no React or DOM imports. Drawing takes an injected Konva API and image loader,
so the browser and a Node backend can interpret the same description.

There is no native window or GUI toolkit: the module-structure specification
removed pywebview and the `--browser`/`--debug` flags, and that removal is the
restructure's only user-visible change. NumPy, Starlette, prompt_toolkit and
pydantic-core are imported directly but currently arrive through other
declared dependencies; the audit distinguishes that coupling from a missing
dependency at runtime.

## Source layout and dependency direction

```text
src/
  etsy_listings/        one Python distribution; __init__ holds only VERSION
    core/               transport-independent backend
      application/      operations shared by server and CLI; deploy/ and ai/ coordinators
      engine/ workspace/ render/ clients/ config/ ai/ market/ batches/ listing_templates/
      connections.py    client and RunContext construction
      errors.py         UserFacingError, the user-facing error base
    server/             FastAPI app (api/), startup (hosting.py), packaged SPA (static/, wheels only)
    cli/                Typer commands, wizards, prompts, terminal; ui.py launches the server
  ui/                   npm project: React source, colocated Vitest tests, dist/ build output
```

```mermaid
graph TD
    CLIUI["cli.ui (launcher)"] -->|"the one CLIâ†’server edge"| HOSTING["server.hosting"]
    CLI["cli: commands, wizards, prompts, terminal"] --> CORE
    CLI --> CLIUI
    HOSTING --> API["server.api: routes, schemas, SSE, caches"]
    API --> CORE["core"]
    SPA["src/ui (React)"] -. "HTTP via generated client" .-> API
    subgraph CORE_INSIDE [core]
        APP["application"] --> ENGINE["engine"]
        APP --> AIP["ai"]
        APP --> MARKET["market"]
        APP --> BATCHES["batches"]
        APP --> TEMPLATES["listing_templates"]
        ENGINE --> WORKSPACE["workspace"]
        ENGINE --> CLIENTS["clients"]
        ENGINE --> RENDER["render"]
        ENGINE --> AIP
        BATCHES --> TEMPLATES
        BATCHES --> WORKSPACE
        TEMPLATES --> WORKSPACE
        AIP --> WORKSPACE
        MARKET --> CLIENTS
        MARKET --> CONFIG["config"]
        WORKSPACE --> CONFIG
        WORKSPACE --> RENDER
    end
```

Core depends on neither adapter. Server and CLI each depend on core and never
on each other, with one deliberate exception: `cli/ui.py` imports
`server.hosting.serve` inside the command body, so registering commands in
`cli/app.py` loads neither FastAPI nor uvicorn. The internal core graph shows
the main flows rather than every import and is not a strict layered tree. The
engine imports the AI proposal store to clear accepted or discarded proposals
after a full apply. `application/ai` composes AI tasks with market research;
`ai` does not itself import `market`. `config.market_weights` owns the
settings value types research consumes, and config does not import market.

Every package `__init__.py` documents its public interface and what it
withholds. Nothing is re-exported from `etsy_listings`, `core` or
`core.application`: a caller imports the module it depends on, so importing a
package never drags in OpenCV, FastAPI or Typer to reach one name.

| Module | Owns | Boundary |
|---|---|---|
| `cli` | Typer commands, terminal presentation of engine reports (`cli/render.py`), command options, prompts and the `auth`/`setup`/`new` wizards' question order (`cli/auth.py`, `cli/setup.py`, `cli/new.py`, with `cli/credentials.py` and `cli/pickers.py`) | Uses engine reports rather than computing a second diff; wizards call core operations for every decision and write; only `cli/ui.py` imports the server, and only `server.hosting` |
| `server` | FastAPI routing and wire schemas (`server/api/`), the one refusal-to-status table (`REFUSAL_STATUS` in `server/api/refusal_status.py`), SSE framing (`server/api/sse.py`), reconnect and disconnect polling, request-serving caches (`imagecache`, `etsystate`), workspace files and their thumbnails (`server/api/files.py`), static SPA serving and app startup/shutdown (`server/hosting.py`, the lifespan in `server/api/app.py`) | Constructs one of each core coordinator and store per process and starts and stops them; decides no workflow rule itself |
| `core/application` | Operations shared by server and CLI: listing reads, edits, creation, rename/delete and pricing plans; the wizards' reusable operations (credentials, workspace setup, shop discovery, garment profiles); mockup-template calibration and preview scenes; listing-template library; batch staging and workflow; startup legacy state import (`state_import.py`); deployment runs (`deploy/`); AI runs, batch AI queue, readiness and proposals (`ai/`); host-supplied seams (`dependencies.py`) and typed refusals (`refusals.py`) | Owns the records that follow a listing or listing template, and holds a listing template's lock around each of its check-then-writes; listing documents and listing-keyed files are edited only through `core/workspace/listing_documents.py` and `core/listing_artifacts.py`; answers with results or typed refusals, never status codes or terminal text; constructing a coordinator starts no thread; takes decoded images and upload streams, never request objects or caches |
| `core/engine` | Stage protocol, comparison, lockfile, lifecycle, runs, previews and status; `stages/etsy_settings.py` resolves a listing's Etsy settings (shipping profile, return policy, production partner, section, processing profile) for the draft, listing and inventory stages | Stages return values; the engine decides execution and records progress. A setting the shop lacks refuses every asking stage with the same reason after that stage's consequence |
| `core/workspace` | Root discovery, layout, reference resolution, file loading, atomic writes, in-place YAML edits (ADR-0055), video probes, Cygwin path translation and request facts; `locks.py`, the process-wide keyed locks for listings, mockup templates and listing templates; `listing_documents.py` is the one reader and writer of `listing.yaml` and takes each listing's lock; `sqlite.py` and `state_kv.py` own every SQLite connection to `.cache/cache.db` and `.state/state.db` (ADR-0078) | Owns workspace layout, containment and SQLite connections; callers may do I/O on paths it supplies, except `listing.yaml`, which every writer edits through `ListingDocuments`, and SQLite databases, which every store opens through `core/workspace/sqlite.py` |
| `core/listing_artifacts.py` | Moving and removing everything keyed by a listing's name: its directory, render cache, previews, market snapshot and cached proposal | One list serves rename, wipe and a pending delete; every operation holds the listing's lock. Designs, garment profiles and pricing plans are reusable and stay. A delete pending its remote retraction (ADR-0035) drops only the snapshot and proposal, since the seller has finished researching the listing. Batch rows and AI runs stay with `core/application/listing_identity.py` |
| `core/render` | Configuration and pure image passes | No workspace knowledge; callers supply images and geometry |
| `core/clients` | Typed protocols, transports, Printify catalog/product and Etsy APIs, OAuth tokens and fakes | Shared transport per vendor; separate caller authority through protocols |
| `core/config` | Validated documents, settings, money, slugs, secrets and local listing refusals | No knowledge of directory layout; path-based loaders and the design-resolution check currently perform file I/O |
| `core/garment_shape` | A garment's shape for a custom listing: its Etsy facts as data (`facts.py`: category, the size and colour variation properties, attributes, SKU, stock, and which blanks have a shape), its listing cells from the Printify catalog (`cells.py`), and those cells as Etsy offerings written and read back from inventory and receipts (`offerings.py`) | Deploy stages, intake and fulfilment's order spec all ask it; `facts.py` is pure so `core/config`'s refusals can read it, and the package `__init__.py` imports nothing, so reading it pulls in no client. Offerings show Printify's colour names, which is what a receipt reads back and the catalog matches a variant by |
| `core/ai` | Provider calls, prompts, saved-listing inputs, validation and cached proposals | Requests and comparison snapshots share one interpretation of saved facts; suggestions enter listing content only through acceptance |
| `core/listing_templates` | Template conversion and frozen document/assets/timestamp capture | Capture occurs under the template write lock before upload; shared references are revalidated at confirm and retry |
| `core/market` | Comparable-listing research, scoring and evidence snapshots | Read-only Etsy data informs wording rather than product facts |
| `core/batches` | Upload validation, archive inspection, staging, name allocation and idempotent local creation | Creates ordinary listings; AI dispatch belongs to `application/ai` |
| `core/backup` | The pinned restic release and which binary to run (`binary.py`, installing through the protected `installation.py`), the restic repository interface (`repository.py`) and its real adapter (`restic.py`, reached only through `core/application/backup_repository.py`), the copy to destinations with its sample check and repair (`destinations.py`, no restic), and this machine's `backup-state.json` and run history (`state.py`) | Knows no workspace; `core/application/backup_repository.py`'s `ConfiguredBackup` joins the `backup:` settings, the `.env` password and the binary |
| `core/user_directory.py` | `user_directory(home)`: `~/.etsy-listings`, this machine's state outside every workspace (Marigold runtime, restic, Grafana, backup state and history) | Every owner takes `home`, so tests never write to the real home directory |
| `core/bounded_cache.py` | `BoundedCache`: the one thread-safe least-recently-used cache, bounded by total `size(value)` (bytes, or entries without a size function), behind every in-process cache of decoded arrays, validation proofs and pixel digests | Locks only bookkeeping, never `get_or_compute`'s computation; an item larger than the whole budget is served, never kept, and evicts nothing; a replaced key counts only its new size |
| `core/connections.py`, `core/errors.py` | Client and `RunContext` construction; `UserFacingError` and the refusal categories (`MissingError`, `ConflictError`, `StaleError`, `RefusedError`) | See the credential invariant below; core names a refusal's category, never its status code |

Three boundaries carry most of the weight. Only `core/workspace` knows the
data tree, including how to enumerate it. Only `core/engine` computes
deployment changes and folds a run's lockfile. Render passes are pure, so
input hashes and golden images describe deterministic work shared by
calibration and deployment.

A `UserFacingError` means the run stopped for a reason the user can act on (a
design too small, a colour that does not exist, copy still carrying a
sentinel), and its message is the whole useful output: the CLI prints it, and
`--all` carries on to the next listing. Anything else is a defect and prints a
traceback; a client sees `INTERNAL_ERROR_MESSAGE` in its place. A refusal picks
one of four categories:

| Category | Means |
|---|---|
| `MissingError` | What the request names is not there: it never was, or something removed or moved it first |
| `ConflictError` | The request is well formed, but what the workspace holds now forbids it: a name already taken, a row with nothing to retry, a template that must be prepared first |
| `StaleError` | The request was made against a revision that has since changed; nothing was written, and the caller reloads and asks again |
| `RefusedError` | The request's own content cannot be taken, whatever the workspace holds: a file that is not an image, a kind the photos cannot be, mask strokes outside the photo |

A core refusal reaches HTTP through one seam. Each refusal class inherits a
category from `core/errors.py` (missing, conflict, stale or refused), and
`server/api/app.py` registers one exception handler per category: `404`,
`409`, `412` and `422`, with `InvalidNameError` and the reserved listing
template name as `400`. Routes let refusals through rather than translating
them. A route catches one only to answer with a richer body (a staging
refusal's remedy, an AI run's reason, the Admin page's field errors), at the
status its category already has. Per-router mappings had drifted: a missing
test design was a `400` while every other missing thing was a `404`, and a
calibration conflict was a `409` or a `412` depending on its message text. A
category in core keeps ADR-0052's rule that core knows no transport, where a
status code on each class would not. `ConfigLoadError` has no category yet: a
document that does not load means different things to different routes, which
still answer it themselves. `template.yaml` is the exception, because
`workspace.template_state` settles what its not loading means.

### Clients, credentials and prompts

`core/connections.py` builds clients and `RunContext` without reading a
credential. Printify tokens, the Etsy app key pair and signed-in bearers
resolve on each request, so a workspace that only renders mockups still plans,
a stage that needs a missing credential reports itself blocked, and a rotated
key takes effect without a restart. `etsy_app_key` is the separate,
non-raising availability question readiness and setup ask; half a pair reads
as absent, since `auth etsy` captures both halves at once and is the remedy
either way. The token store resolves its keystring inside each refresh, so
`auth --check` can build one for a workspace with no credentials. Shop lookups
attach a bearer only when a sign-in exists, and market requests never attach
one: Etsy rotates the refresh token on every use, and a refresh research does
not need is a chance to race a deploy for the one valid token. `setup` and
`auth` verify a token the user has just typed through `printify_client_for`
before it is stored, because a stored unverified credential makes a workspace
that looks configured and is not. `credentials_root` lets the e2e layer borrow
a configured workspace's credentials while every cache stays in its disposable
workspace. Nothing in the
server calls `connections` for a client. `create_app` takes
`connections.run_context` as `Deployments`' `ContextFactory`, and an
`application.dependencies.ClientFactories` for every other client: the Etsy
listing and shop clients, the Printify product and catalog clients, and the AI
coordinator's market client. It keeps that record on `app.state`, and routes
read it through `app_state.clients`. `DEFAULT_CLIENTS` holds `connections`'
own factories and is what `ui` serves with. Core operations that need a client
take its factory as an argument, as setup's `shop_discovery.etsy_access` takes
the shop client, and the CLI passes `connections`' factory itself.

Tests pass fakes through the same seams instead of patching `connections`.
`tests/support/clients.py`'s `FakeClients` builds a `ClientFactories` over the
in-memory fakes, and the `fake_clients` fixture gives every layer one; a test
that needs `connections`' real token handling over a scripted network passes
`http=` and `oauth=` to its Etsy factories. A record of factories beat a
module-level patch because a patch silently reaches every caller of the
module, including ones the test never meant to fake, and stops working once a
caller holds the function rather than the module.

Every seam a host fills lives in `application/dependencies.py`, not beside the
worker that calls it, because the deploy executor and the AI runner are
implementation-only: a host names the seam without importing the machinery
behind the coordinator. Everything else an operation coordinates through (the
AI run registry, the batch queue, AI readiness and the deploy-to-AI handoff) is
core's own and taken as its concrete class; with one implementation each, an
interface would have had nothing to vary.

`core/application/credentials.py` owns finding, verifying and storing a
credential and both halves of the Etsy grant around the browser step;
`cli/credentials.py` owns asking for one and saying what happened.
`cli/prompts.py` chooses the terminal backend and handles cancellation;
`cli/terminal.py` is a standard-library leaf for encoding and presentation.
None of the three CLI modules is importable from core.

Local commands are reached through one injected host, `core/ai/host.py`.
`CommandHost` finds a command (`which`) and runs it to completion (`run`);
`CliHost` adds `run_managed`, the process-tree owner in `ai/process.py`.
`LOCAL_CLI_HOST` is the machine itself, through `shutil.which`,
`subprocess.run` and `run_managed`, adding no policy of its own. `t3_providers`
passes one to the `T3Client` every AI task waits through. `cli/prompts.py` wraps a `CommandHost` in a `PromptHost`
with the rest of what choosing a backend asks: whether this is Windows,
whether prompt_toolkit can draw, and how a plain line is read. Its two-step
fzf lookup (`shutil.which`, then cygwin's `sh.exe` beside `cygpath`) asks
that host, so a cygwin-only fzf is found exactly as before. Every function
defaults to this machine, so wizards and the server pass nothing. Tests
describe a machine with `tests/support/cli_host.py.ScriptedCliHost`, an
argv-prefix table that records each call, rather than patching `shutil` and
`subprocess` in each module that uses them.

Template configuration reads still open the current UTF-8 bytes, with existing
calibration lock scopes unchanged. A bounded content-keyed cache reuses parsing for documents up
to 64 KiB, then returns a deep copy because placement lists remain mutable.
External edits, including same-size writes with restored timestamps, therefore
remain visible. Larger documents bypass that parse cache.

## What `plan` and `apply` actually do

```mermaid
sequenceDiagram
    participant User
    participant CLI as cli
    participant WS as core.workspace
    participant Engine as core.engine
    participant Stage as Stage (STAGES)
    participant Render as core.render
    participant Lock as state.lock.json

    User->>CLI: etsy-listings plan take-a-hike
    CLI->>WS: discover(--root / env / walk up)
    CLI->>Engine: plan_listings(ctx, names, STAGES)

    loop each listing, continue-on-error
        Engine->>Lock: read (or start empty)
        Engine->>Engine: build_plan(ctx, listing, lock, STAGES)

        loop each stage, in pipeline order (ADR-0007)
            Engine->>Lock: parse_applied_for(stage.name, stage.applied_model)
            Engine->>Stage: desired(ctx, listing, applied)
            alt desired is not Blocked
                Engine->>Stage: read_live(ctx, listing, lock, applied)
                Engine->>Stage: plan(desired, applied, live) â†’ Verdict
            else desired is Blocked
                Engine->>Engine: record blocked StagePlan without live read
            end
        end

        Engine-->>CLI: on_planned(listing, PlannedRun)
        CLI->>User: format_plan(plan)
    end

    Engine-->>CLI: RunReport
    CLI->>User: exit 1 if report.failed

    Note over User,Lock: apply is the same walk, then the writes
    User->>CLI: etsy-listings apply take-a-hike
    CLI->>Engine: apply_listings(ctx, names, STAGES)
    Engine->>Engine: build_plan(...), then execute(ctx, planned, lock)
    Engine->>Stage: apply(...) — strictly sequential (ADR-0009)
    Stage->>Render: render(design, base, cfg) per colour
    Stage-->>Engine: StageApplyResult(applied, outputs)
    Engine->>Lock: write merged lockfile
```

The normal pipeline is `RenderStage`, `PrintifyProductStage`, `PublishStage`,
`EtsyListingStage`, `EtsyMediaStage`, then `EtsyVideosStage`, as exported by
`core/engine/stages/__init__.py`. Lifecycle handling selects a retract or
retire/resume path when needed. AI proposals are an editor workflow rather
than an engine generation stage.

After each successful stage, execute records the folded lockfile. Later stages
receive newly minted remote ids while still comparing against the previous
run's applied documents. A failure retains progress with an incomplete marker
so the next run can resume. Reviewed browser applies replan and verify the
plan fingerprint before executing, which leaves out a stage chosen at apply
(`etsy_activate`, ADR-0039's amendment); run resources stream progress and
allow a browser to reattach.

## The three-way comparison

Each stage's own `plan()` compares three states using the shared helpers in
`core/engine/change.py`:

```mermaid
graph LR
    D["<b>desired</b><br/>config files + rendered mockups"] --> Diff{"stage.plan()"}
    A["<b>last applied</b><br/>state.lock.json â†’ applied.&lt;stage&gt;"] --> Diff
    L["<b>live</b><br/>Printify + Etsy<br/>or local output existence"] --> Diff
    Diff --> SP["StagePlan(will_run, changes, drift)"]

    D -. "â‰  applied â‡’ a change you made".- A
    A -. "â‰  live â‡’ drift, someone edited outside the tool".- L
```

`local = True` means there is no remote drift to report; it does not suppress
`read_live()`. Render reads the existence of previously applied output files
and recorded scene hashes, returning `RenderLive` when applied state exists.
It reports missing local outputs as work to redo. `None` can also mean a remote
resource has not yet been created; each stage interprets its own live type.

## Two hashes, doing different jobs

```mermaid
graph TD
    Design["design bytes"] --> IH
    Template["template.yaml without labels + colour images"] --> IH
    Cfg["resolved RenderConfig per colour"] --> IH
    IH["<b>render input_hash</b><br/>canonical_hash(render input payload)"] --> Rerender{"re-render?"}

    Png[".cache/renders/*.png bytes"] --> OH["<b>outputs</b><br/>per-file content hash"]
    OH --> Reupload{"re-upload?"}
```

Separate hashes allow changed rendered bytes to trigger uploads independently
of input changes. They do not themselves force a re-render after a library
upgrade: current input and scene hashes have no renderer revision, so existing
renders and previews can survive such a change. Exact library pins constrain
this risk; an intentional renderer/library change needs cache invalidation
until that gap is repaired. `applied_at`, `tool_version`, `remote` and absolute
paths never enter a hash; paths that do are workspace-relative and
forward-slashed, so a Windows machine and a Linux runner agree.

`Lockfile.input_hash()` hashes the whole applied subtree. The render stage also
hashes its own input payload and each scene payload. Reviewed applies hash the
presentation `Plan` and stable stage review-input digests without snapshots;
cache and OAuth code use hashes for other purposes. The restriction on
volatile deployment inputs is not a ban on those separate keys. Render stages
expose their input digest through the optional `review_hash` hook:
design/photo/template-byte edits invalidate a reviewed apply even when action
paths and reasons remain identical (ADR-0039). Preview completion and
transient CDN URLs remain excluded from review identity.

The template hash has one narrow exception to hashing a file's raw bytes.
Hashing bytes is deliberate: it counts an edit a parser would round-trip away as
a change. But a template's `labels:` are for finding it and never change a
pixel, so the render stage hashes `template.yaml` with that top-level key removed,
by the same text-preserving edit that writes it (ADR-0055). A file with no key
hashes exactly as it always did, and removing a key the app wrote gives back the
original bytes. When the key cannot be removed, such as a label another value
shares through a YAML alias, the hash falls back to the raw bytes, and a label
edit there costs one re-render. A seller's comment left beside a hand-written key
can do the same, once. Nothing else in the file is exempt.

The calibration revision is not a render hash (ADR-0054) and does cover labels,
because it fences the whole saved document; nothing rendered may depend on it.
`put_config` queues no preparation work for a save that changed only labels,
since neither reconciling maps nor coverage inference can follow from one.

An editor preview names the revision its draft was read at and sends that
revision's labels. The server accepts it while the saved document, given those
labels, hashes to that revision, so a label save neither refuses a frame in flight
nor makes the client ask for a new one. Any other change still refuses it.

## The calibrator

```mermaid
graph LR
    Canvas["Calibrate tab<br/>quad handles + sliders"] -->|"POST /preview?scale=editor<br/>(debounced)"| API["server/api/templates.py"]
    Tab["Preview tab<br/><i>on demand</i>"] -->|"POST /preview?scale=full"| API
    API --> Op["core/application/scene_previews.py<br/><i>this scene at this size, either renderer</i>"]
    Op -->|"decode"| Cache["server/api/imagecache.py<br/><i>decoded photo, linear artwork, maps</i>"]
    Op --> RenderPipe["core/render/pipeline.py<br/><i>the same code apply runs</i>"]
    RenderPipe -->|"frame"| API
    API -->|WebP| Canvas
    API -->|PNG| Tab
    Canvas -->|"PUT /config"| API
    API -->|"save_config"| Yaml["mockup-templates/&lt;set&gt;/template.yaml"]
    Yaml -->|read by| Stage["engine render stage"]
```

The preview is the real renderer, not an approximation — that is the whole
point of calibrating in a browser. `template.yaml` is the artefact the
calibrator produces and the render stage consumes. Separately, browser
deployment plan runs call `preview_listing()` after planning and write
full-size, content-addressed previews. Apply copies a matching preview into
render outputs instead of rendering again, retaining the preview for
reattachment (ADR-0040). Those deployment previews are distinct from the
calibrator's HTTP previews. While planning, the render stage declares the
outputs it will rewrite (`rewrites()`, carried to later stages as
`RunContext.rewrites`), so `etsy_media` hashes the preview — or reports the
image pending — instead of the render about to be replaced. A plan run plans
each previewed listing again once its previews exist; that later plan is the
one reviewed, and it reports a re-rendered image as changed only when its
bytes differ.

The stage renders two kinds of image, a scene (`SceneWork`) and one gallery entry's layers over its
scene (`LayerWork`), through one set of loops over `ImageWork`. Previews have one dependency: a
layered image waits for its own scene's picture and for nothing else. At most `PREVIEW_WORKERS`
scenes render at once, since each holds full-size arrays, and one layer drawing runs beside them.
Every event is sent from the run's own thread, in the order the previews finish, which readers must
not rely on.

"Real renderer" is structural rather than a claim maintained by hand. Both
paths ask `Workspace.scene_photo()` which photo a scene composites over and
what its derived maps cache under, and both composite through
`render_scene()`. The one thing the preview does differently is where its
geometry comes from — the unsaved boxes under the user's cursor, not the file
on disk — which is exactly the difference that makes it a preview.
`application.mockup_templates` decides the scene (photo, layers, design) and
composites it. `application.scene_previews` is what every picture asks: `saved_scene`
and `draft_scene` take a size and a decoder (`SceneImages`) and answer with a
finished picture for either renderer, a `RenderedScene` (the PNG the render stage
writes, with its identity) or an editor-size `SceneFrame`. It owns whether a draft
still matches what is saved, through the rules gathered in
`application.preparation.draft_rules`, and turns prepared files it cannot use into
`PreparationRequiredError`. The decoder is a real seam: the server's memo
(`server/api/imagecache.py`, request-serving state that stays out of core) and
`DISK_IMAGES`, which the scene warmer uses. `server/api/scene_responses.py` turns a
picture into a response: the WebP encoding of a frame, and the identity headers
and `304` of a rendered scene.

Calibration is judged by eye, so the artwork a preview may use is open: the
server's bundled targets plus whatever the seller uploads.
`application.calibration_designs` stores uploads in the workspace's
`test-designs/`, never in `designs/`, which holds artwork listings ship; a
calibration target is not a product. It decides what an upload may be called
and refuses bytes that do not decode as an image before writing anything; the
route decodes the multipart request, so only bytes and a filename enter core.

Position mode is the one place a browser composes a scene. While a listing's
position is ahead of its composite, `pages/editor/positions/liveRenderer.ts` draws
the photo and each layer's artwork with WebGL, so a gesture never waits on a
render. `layer_artwork` resolves that artwork as `saved_scene` does. The picture is
a stand-in that no hash, lockfile or file ever sees (ADR-0058).

Listings may hold their own absolute position for a template (ADR-0058), so a
recalibrated box never moves them; the next `plan` re-checks each against the
limits. The calibrator therefore names those listings above its workbench, and
reads the list again after each save: `positioned_listings()` in
`application.mockup_templates`, served at
`GET /api/templates/{name}/positioned-listings`. It reads raw listing documents
and writes none.

The design a preview prints comes from an open library: the three bundled
targets in `server/api/static/` plus PNGs the user uploads into the workspace's
`test-designs/` (`core/application/calibration_designs.py`). A fixed set would
not do, because calibration is judged by eye: the grid target shows whether the
warp is right and says nothing about how a real ink weight sits on a garment.

### Renderer configuration and calibration recovery

Templates require `renderer.type` and put active settings in `renderer.config`.
Photo warp retains the existing pure numerical pipeline. Marigold settings parse
without installing or importing model dependencies. Marigold rendering requires
current complete durable maps and refuses missing or stale preparation. Old top-level `shade` and `displace` are rejected,
including mixed-format preview bodies. Multiple placements require safe, unique
IDs; production creation uses UUIDs and geometry, recolouring and reorder preserve
them. Single and colour-matrix placements use `None` internally.

`workspace.calibration.CalibrationStore` holds the mockup-template lock of
`core/workspace/locks.py` per validated, canonical template directory. In-workspace
aliases share that lock; aliases outside the workspace are refused before IO. It is
a separate domain from the listing and listing-template locks. All template-config writers use its recoverable transaction.

`workspace.template_state` is the one way to ask what a template's saved state is.
A folder is absent (no `template.yaml`), unreadable (one that will not load), in
need of repair (a calibration transaction stands in the way) or loaded, and reading
that never raises, so one bad template stays that template's problem: the rail
lists it with its reason, a listing check skips it and the render stage answers
`Blocked`. A caller names what it needs from the answer: `.config` to skip what
will not load, `.reason` to report it, `.require()` for the config or the state's
refusal. Those refusals carry categories (a missing config is `MissingError`, an
unreadable one and a needed repair `ConflictError`); routes that answered a
template which does not load with their own status keep it.

The two reads differ in one thing, who may roll a transaction forward.
`template_state(workspace, name)` is the observer's and writes nothing: a
transaction reads as needing repair, so a CLI cannot finish a live server save.
`CalibrationStore.state(name)` is the owner's, for server operations: it recovers
an interrupted transaction first, and reports one it cannot trust as needing repair.
Whatever `plan` can reach (the render stage, map readiness, `Artifacts.saved_inputs`,
scene composition, `CalibrationStore.mask`) observes, wherever it runs. So
`Preparations.recover` rolls every template forward when the server starts, before
any job resumes. One server per workspace remains the ownership assumption.

A save validates its revision and ordered mask operations, stages payloads and
backups in the template-owned `_renderer/calibration-transaction/`, flushes commit intent,
replaces destinations and verifies checksums before cleanup. Missing intent means
discard staging; durable intent means roll forward the entire validated payload
set. Damaged recovery data blocks reading with a repair explanation. Saved request
receipts deduplicate exact retries and reject reused IDs with different content.
Every durable JSON record here and in preparation (mask metadata, brush history,
receipts, transaction manifests, map and prediction pointers, job journals, runtime
pointers) is a frozen pydantic model read with `model_validate_json`; its JSON dump
is the file, byte for byte, so no reader indexes a dict by key.
The revision covers effective config, resolved main-photo pixels and filename,
and saved mask checksums. It excludes inactive renderer settings and brush history.
Config GET returns that revision as its ETag. The required save envelope and
If-Match HTTP adapter remain part of the editor integration stage.

Automatic and edited full-photo grayscale PNGs live under `_renderer/masks/`, with stable-ID
subdirectories only for multiple templates. Metadata binds them to the main photo
and records the automatic algorithm version and PNG checksums. Normal rebuilding
preserves both masks; explicit fresh baseline refresh replaces them only when no
manual correction would be lost. A changed photo requires explicit mask reset.
Reset copies the durable automatic raster. Undo uses cached whole-stroke raster
checkpoints bound to the committed edited checksum; missing or damaged history
loses Undo without losing the saved mask. Config and flattened mask edits commit
together. `_renderer/renderer-settings.json` preserves last-saved inactive settings and
renderer selection restores them without preparing anything.

Workspace resolves the colour-matrix main photo by ordinal filename ordering of
actual colour photos. Fixed-scene kinds use `scene.png`; a stray scene file cannot
replace the colour-matrix reference. Reference identity includes decoded RGB pixels,
dimensions, filename and the conversion version.

### Two sizes, one pipeline

A drag emits a preview request every few frames, and at a real garment photo's
resolution each one re-decoded the mockup PNG and the design PNG from disk,
warped at full size, and PNG-encoded several megabytes — seconds of work per
frame, for an image about to be replaced. So the two things a preview is *for*
were separated:

| | Calibrate tab | Preview tab |
|---|---|---|
| Request | `?scale=editor` | `?scale=full` |
| Base | downscaled to `EDITOR_MAX_EDGE` (900px) | the photo's own size |
| Encoding | WebP, low effort | `encode_png`, as `apply` writes |
| When | debounced, one in flight at a time | on opening the tab, then only on Re-render |

Both run `render_scene()` over the same photo and derived maps. What differs
is how many pixels the server is asked to spend, which is why the fast one is
still honest: it is the output, at a size you can drag against.

The Preview tab renders itself on first sight and then holds still. A config
edit afterwards does not re-run it — a full-size set is minutes of work, and a
nudged box is not a request for it — but it must not silently become a picture
of geometry that has moved on either, so Re-render turns red. The panel stays
mounted behind the canvas rather than unmounting, or flicking between tabs
would throw the renders away and "there is none, so render" would fire on a
set that had just been rendered.

Two consequences worth knowing:

- **Bounding boxes stay in the photo's true pixel space.** `template.yaml`
  stores them there, so `application.mockup_templates.scaled` scales them (and
  `displace.strength`, which is denominated in absolute pixels) onto the
  smaller canvas, and the client is *told* the true size in
  `TemplateSummary.width`/`height` rather than measuring the image it is
  drawing over. Measuring it would save every box a few times too small, with
  nothing on screen looking wrong.
- **`server/api/imagecache.py` memoises what the loop re-reads** — the decoded
  photo at each size, the decoded design, and the derived maps — keyed on path
  and mtime, bounded by total bytes rather than entry count (a
  `core/bounded_cache.BoundedCache`, 384 MiB). It is request-serving
  infrastructure, so it sits in `server`, not in `core/render/io.py` or the
  calibrator operation: the render stage reads each file once per run and
  needs no cache, and giving it one would put mutable process state under the
  pure layer for nobody's benefit.

## Server lifecycle, runs, AI and batch creation

`etsy-listings ui` runs `cli/ui.py`, which opens the workspace and calls
`server.hosting.serve`; that runs `create_app(workspace)` under uvicorn on the
main thread, which owns Ctrl-C. `create_app` constructs one
`ProposalStore`, staging and batch store, `AiCoordinator`
(`core/application/ai`: run registry, runner and batch queue) and
`Deployments` (`core/application/deploy`: registry, FIFO executor and review
check) per server process. Constructing them starts nothing. The lifespan runs `ensure_state_imported` first (importing any legacy `.state/` JSON/JSONL records into `.state/state.db` once), starts preparations, sweeps expired staging, starts deployments, then starts AI work (returning interrupted batch rows to the queue), scene warming, backups and timed jobs. On shutdown it stops the job gate, scheduler, backups, scene warmer, AI work, deployments, preparations, and backdrop measurements, then calls `close_all_dbs()` so every SQLite handle closes cleanly on Windows. uvicorn waits for the lifespan without a timeout.

FastAPI serves the generated-contract routes and the built SPA. React Router
provides the dashboard, listings and editor, individual/workspace deployment,
listing-template editor, the batches index, batch upload/staging/summary/review and mockup calibrator
routes (`src/ui/src/main.tsx`). Setup and authentication remain terminal
workflows, not a web setup wizard.

Deployment uses one FIFO worker for the workspace. The registry reserves
listing names when a run is queued; reviewed applies carry fingerprints and
the exact reviewed listing set, checked by `Deployments.submit` before
anything is queued (ADR-0039, ADR-0042). Core owns run identity, event
buffering, retention and the blocking `wait_for_events`; `server/api/runs.py`
and `server/api/airuns.py` translate requests into commands, frame events as
SSE, honour `Last-Event-ID` replay and poll for disconnects. Closing an SSE
connection never cancels work. AI runs have their own registry and thread per
run; cancelling one kills the waiting `t3` process tree and discards the answer,
while the T3 turn itself may still finish in T3 Code (`t3` cannot interrupt one). Both registries
live in memory and are lost on process restart; listing state, cached
proposals and batch records persist on disk. There is no run-history recorder.

The AI runner optionally drafts an empty brief, extracts three buyer queries,
researches comparable Etsy listings, then generates and validates a proposal.
`settings.yaml`'s ordered `ai.providers` lists T3 entries for all tasks (ADR-0056):
each holds a T3 provider instance id (`name`), `enabled`, a `model` and the model
`options` passed as `--option` (*AI tasks in T3 Code* below). Missing AI settings use
Codex, Claude and Grok at their default models; omitted providers are off. The factory captures entries
before scheduling a run, so edits affect subsequent runs and readiness checks,
while repairs and fallback keep their captured preferences. A turn that fails,
stops to ask, or finds T3 Code stopped lets the next entry try, as does a provider
instance T3 Code has turned off (`t3` refuses it before a thread exists, and the
refusal is the reason the run reports). Readiness cannot see that ahead of a run: `t3`
has no command that lists provider instances. There is one
same-thread repair for invalid output. Time limits come from
`settings.yaml` and are captured with the providers (ADR-0057): each provider
tried gets a fresh step (`ai.step_limit_minutes`, default 5) that its repair
shares, clipped to the whole run (`ai.run_limit_minutes`, default 20). One
`RunBudget` covers a run's tasks, fallbacks and market research; the runner's
watchdog reads the same deadline and stops the waiting `t3`. Readiness
(`application/ai/readiness.py`) decides whether a run may start: T3 Code must be
running and hold the workspace's T3 project (`custom_designs.design_runs.t3_project`,
or the workspace root), the project custom-design runs use, asked once per check. Market
search/stat caches live for seven days; the latest per-listing evidence
snapshot is separate. Research is read-only and supplies wording evidence
rather than new garment facts (ADR-0044). The runner may save an automatically
drafted brief after rechecking that it is still empty; SEO suggestions enter
the listing through the seller's acceptance workflow (ADR-0003).

The process owner (`ai/process.py`) ends remaining descendants on launcher completion,
timeout or cancellation and drains its pipe readers before returning. On
Windows 10 or later, process creation atomically assigns an unnamed,
non-inherited kill-on-close Job Object through `PROC_THREAD_ATTRIBUTE_JOB_LIST`;
the job retains descendants after their launcher exits. Cleanup checks the
job's active-process count within the same five-second allowance. POSIX uses
a new session and observes exit with `waitid(WNOWAIT)`, retaining the unreaped
leader until group termination so its PID/PGID cannot be reused. Children must
remain in that process group on POSIX. Platform details stay inside the
process owner; the waiting `t3` and Real-ESRGAN use the same public runner
(ADR-0056, ADR-0057).
Admin offers a fixed model list per provider; a saved model outside it is kept, passed
as it is, and warned about without blocking runs.
Invalid saved settings become the coordinator's `AiNotReadyError` refusal before a
run is registered. Listing readiness and run start report the same file/key
detail; batch readiness carries that detail and a correction remedy while
keeping staging. Only configuration-loading failures are adapted this way.

### AI tasks in T3 Code

`application/ai/t3_provider.py` runs each task (brief, Etsy searches, SEO copy) as one
thread in the workspace's T3 project, titled `AI SEO: <listing> · <task>`:
`t3 thread start <project> - --provider <p> --model <m> [--option k=v] --title <t>
--output-schema <file> --wait --json`, with the prompt on stdin and the design image's
absolute path appended for the agent to open (threads run in the project folder, which
holds the flattened copy under `.cache/`). `--wait --json` prints `threadId`, `status`,
`reply`, `error` and `output`, the object matching the schema; exit 1 is a failed run
and 2 an agent waiting for an answer. Validation stays the app's: the one repair is
`t3 thread send <thread> - --output-schema <file> --wait --json` carrying only the
reasons, since the thread holds the first answer. The waiting `t3` runs under
`run_managed`, so a timeout or Stop kills it and its `node` child.

Rows saved in the retired CLI shape (`name: codex|claude|grok`, optional `model` and
`effort`) load as their T3 entries, and Admin's next save writes the new shape:
`codex` stays provider `codex` (default model `gpt-6.2-sol`, effort as the
`reasoningEffort` option), `claude` becomes `claudeAgent` (`claude-opus-5-5`, effort as
`effort`) and `grok` becomes `cursor`, T3 Code's Grok Build (`grok-4.7`; T3 Code
publishes no effort option for it, so a Grok effort is dropped). A saved model is kept
as it is.

`ProposalStore` retains one latest proposal with its input snapshot,
generation time, origin and per-section resolutions. Staleness is judged on
every read (`core/application/ai/listing_proposals.py`), never stored; stale
proposals remain reviewable. A proposal is persisted in `.state/state.db` (`proposals` table)
before its streamed event, and full successful apply clears it through the engine, including
CLI apply (ADR-0049, ADR-0050, ADR-0078). It is one of the app's records, so a cache wipe keeps the
seller's choices on it (ADR-0071).

In the editor, `useProposalReview` (`pages/editor/aiSeo/`) is the one owner of
which proposal is shown and how a seller's drawer choices reach the store. A
live run's `proposal` event outranks any cache read; a finished run's replay is
history and is ignored, because the server's record owns the resolutions.
Resolution writes go one at a time, and a choice not yet acknowledged overlays
every read, so an autosave's read cannot reopen a drawer whose resolution is
still in flight. Queued choices still go out after the editor navigates away.
An answer that lands after a newer read acknowledges its section without
replacing that read's staleness, then reads again. The accepted text itself
travels through ordinary autosave, not these writes.

Listing templates are distinct from mockup templates: they capture commercial
configuration and media references, while mockup templates define render
geometry. Upload staging freezes the selected listing-template document and
owned assets under its write lock. The server decodes multipart uploads into
byte streams; bounded loose-PNG/ZIP inspection in `core/batches` precedes
review. Staging is the one write: each PNG is streamed to
`uploads/<sha256>.png`, identical bytes merge into one row, and `session.json`
is written last; any refusal removes the session's folder. Review writes
nothing. A row's name and the `designs/` file its bytes already are depend on
the workspace, which changes between reads, so both are worked out on every
read from the stored base names. Confirm and retry revalidate shared references and allocate names
under the listing's document lock. They create ordinary listings and retained batch records,
idempotently, without deploying (ADR-0047, ADR-0051). Only a new batch asks
whether AI could draft; a confirm finishing a batch an earlier one began does
not, because its listings are already half made. Each row's upload is kept
beside the batch, so Retry and the summary of a never-created row still have it
after the staging session has gone. A staging session (`.cache/staging/<id>/session.json`) is schema-versioned JSON written
atomically; a confirmed batch lives in `.state/state.db` (`batches` and `batch_rows`, with an
index on `listing_name` for atomic renames, ADR-0078), while `.state/batches/<id>/` keeps its
frozen template files and failed-row uploads on disk so Retry works after a cache wipe (ADR-0071).
A record with an unknown `schema`, or one that will not parse, is absent. Staging is cache. A batch
keeps its staging session's id, so a second confirm finds the batch the first
wrote. A staging session may instead target an existing batch, adding designs
to it; its id is then a fresh one, never the batch's. Such an add freezes the
batch's own template copy rather than the listing template's current document,
and a batch has at most one. Its confirm keeps each upload beside the batch,
then appends the staged rows under their staged ids under the batch's and the
session's locks, so a repeat finds them and appends nothing; the session goes
once every added row is created or kept. It asks whether AI could draft, as a
new batch does. Deleting a batch removes its add; an add that expires leaves
the batch. A failed row keeps its last run's steps, so it still shows where it
failed after the server that ran it has gone. Staging expires seven days after
its last edit, a session folder with no readable record by the folder's own
age, and is swept at startup and before the Batches page is listed. `BatchQueue`
dispatches queued rows through the existing AI runner, defaults to one concurrent batch
row, reads the workspace concurrency setting, round-robins across batches and
recovers interrupted rows on restart (ADR-0048).

A batch's review (`src/ui/src/pages/review/`) goes from listing to listing on one read,
`GET /api/batches/{id}/review`, which `core/application/batch_review.py` builds over the
whole batch: words, images, how the garment, description and price compare with the batch's
frozen template, and what is flagged. The comparison and the state of a flag are pure
functions in `core/batches/reviewing.py`. A row stores its flags and its answers about the
setup beside `reviewed`, and `BatchStore` keeps flags and approval apart: a flag clears the
approval, and an approval or a deploy clears the flags. A flag holds the version of the image
it was put on, so an edited image counts as changed. The read has the scene warmer draw the
batch's scenes, the listings that wait first. `reviewRules.ts` alone decides which listing
waits, what the main button says and what the last screen offers, for the laptop's layout and
the phone's ([technical design](features/batch-review-20261224/technical-design.md)).

Batch-origin AI runs stop after drafting an empty brief, preserving a brief the
seller has already written. Their market and SEO steps are skipped, and no
snapshot or proposal is generated. Batch readiness therefore checks only the
brief prompt and provider. Manual AI Mode runs the full chain from the current
saved brief after the seller has reviewed it. Retry, Resume, and restart recovery
retain the brief-only boundary (ADR-0048, amendment 2026-10-29).

Before a browser plan or apply begins, `Deployments` yields its listings to the
`AiCoordinator`, which cancels their queued batch AI, stops and awaits active
AI, and holds those names against new AI until deployment ends (ADR-0050).

`create_app` also builds one `JobGate` (`core/application/job_gate.py`) and
passes it to `Deployments`, the `AiCoordinator` and its batch queue,
`Preparations`, the scene warmer and the scheduler. It is the workspace backup's pause
(workspace-backup spec, *Pausing jobs*). A unit of work is admitted when it
starts and holds a ticket until it ends. The gate owns the rules every
coordinator shares, so the races are fixed and tested once
(`tests/core/unit/test_job_gate.py`). It has three ways in, one per kind of
caller:

- `admit` answers a ticket now, or none while paused. The batch queue and each
  Prepare lane use it, because their durable queue already records what
  waits. They leave the work queued and look again from `on_resume`.
- `hold` starts work now, or in line once the pause ends. A manual AI run uses
  it, because it has nowhere else to wait. The gate keeps the line, so a
  resume that lands just before the run joins it still starts the run.
- `wait_admit` blocks in line until admitted, and gives up when the gate
  stops. The deploy executor, the scene warmer loops and each timed job use it.

What a ticket is handed to owns it. An AI run, manual or batch, releases its
ticket in `finish`, after its listeners have written the batch row, and a
refused `create` releases it at once. A Prepare lane's turn and a warmer pass
run inside a `with ticket` block. A deploy run executes inside one. Held work
that fails to start loses its ticket in the gate.

While the gate is paused nothing is admitted. Submissions are still accepted:
deploy runs stay queued, a manual AI run is answered in a `queued` phase,
batch rows and Prepare jobs stay queued, and warmer requests wait. Summaries
report this as `waiting_for_backup`, from the gate's `holds(queued=...)` on
each read, and never store it (plan decision P4). `wait_idle` counts tickets,
not queued work, so it ends once the work in flight has finished and names the
oldest job it is waiting for. A backup pauses before it waits. That keeps a
deploy already yielding to an AI run safe, because finishing work in flight
needs no admission. Resume starts the line in order, then tells each
`on_resume` listener; one that fails does not stop the rest. On shutdown the
lifespan stops the gate first. That closes admission for good, ends a pending
wait and every `wait_admit`, and leaves the line unstarted. Each coordinator's
own stop then drops what it holds as it drops queued work. Held deploy runs
end as queued runs do, held manual AI runs end `cancelled`, and batch rows and
Prepare jobs stay queued on disk for the next start.

### Shop administration

The SPA's `/admin` route owns Shop navigation and serializes blur saves against
`GET` and `PATCH /api/admin/shop`. Shop and Settings saves share one write contract: the
body is a merge patch of only the fields changed, the revision goes in `If-Match`, and a
refusal's `field_errors` are keyed by patch path (`weights.reviews`, `renewal`), so the
page's save queue (`useSaveQueue`) tracks, supersedes and retries each leaf on its own.
Separate `/connections` and `/lookups` reads
build their clients through the app's `ClientFactories` (`app_state.clients`).
`core/application/shop_settings.py` owns configured-identity retention and the
editable key set; `core/application/yaml_documents.py` is the one editor it and
`workspace_settings.py` share for `shop.yaml` and `settings.yaml`: whole-document
validation, field errors keyed by dotted path, and one refusal pair. `core/workspace/revisions.py` owns exact-byte hashes and a per-path process
lock around read, revision comparison, validation and atomic replace. A stale
revision refuses with 412 and `kind: "stale"`; invalid values refuse with field
errors and 422. Both are a typed `SaveRefusal` body (`server/api/refusal_status.py`) rather than
`{"detail": ...}`, so the page tells a conflict from field errors without
parsing text.
Semantic no-ops leave the source bytes and file untouched, per ADR-0055. A
conflict never overwrites an external edit, even a comment-only one: the page
reloads instead. An optional file such as `settings.yaml` is read with
`absent_ok`, as no bytes at `ABSENT_REVISION`, and a save against that
revision creates it. Absent is not the empty file's hash, so a file that
appears meanwhile, even an empty one, is an external edit like any other.

A successful save replaces the server workspace's defaults inside the same
revision lock, after the replace succeeds (`replace_if_unchanged(adopt=...)`),
so saves publish in the order they reached the file: a save made against
another save's revision always publishes after it, and a refused or failed
write publishes nothing. Deployment plan
and apply jobs capture `Workspace.snapshot()` when execution starts, and batch
creation captures it before creating rows. Active work therefore keeps its
starting defaults while subsequent work sees edits. Saves never rewrite listing
files, lockfiles or remote state. Etsy reference names and return-policy terms
still resolve at deployment. Etsy lists are fetched on focus or explicit retry,
without a disk TTL cache, per ADR-0033.

Currency edits are restricted at the application boundary to the 21 Etsy
Payments currencies with ISO 4217 exponent 2. VND is excluded because
`Money.minor_units` multiplies by 100, per ADR-0019. The Defaults model retains
its existing currency and string-field compatibility; saved explicit prices
remain subject to ADR-0006 validation.

### Settings administration

`settings.yaml` has three reads on `Workspace`, one per thing a broken file can mean,
so a reader names its intent rather than deciding the policy. `capture_settings()`
is a run's: it raises, and the run fails with the message; a run reads once, so its
limits, providers and market weights share a revision (ADR-0057).
`settings_or_problem()` answers `Settings | SettingsProblem` for a read whose answer
carries the problem: the render stage's `Blocked`, a listing's issue, AI readiness,
a route's refusal. `settings_if_readable(skipping=...)` is a best-effort follow-up's
and logs what it skipped: queueing coverage, or the batch queue's dispatch, which has
no slots until the file is fixed. `ConfigLoadError` keeps no category for this: the
same broken file is all three.

Admin's Settings tab reads and patches `settings.yaml` through
`core/application/workspace_settings.py`. Its exact-byte revision is independent
of `shop.yaml`. The shared workspace revision lock covers the read, revision
comparison, whole-document validation and atomic replacement; source editing
preserves untouched bytes and no-op saves do not replace the file (ADR-0055).
An absent file uses defaults without creating it; invalid files refuse to load
or dispatch batch work. The page serializes saves and adopts returned revisions;
a conflict requires reload and never reapplies an old patch automatically.

Every save goes through `core/application/settings_save.py`, which owns what a
change sets off: it refuses a destination it cannot create and creates the
added ones after the write, wakes the AI queue when `batch_ai.concurrency`
changes, wakes backups when any backup key changes, and asks for position
coverage when the limits widen. It receives these coordinators from the host,
which keeps owning their lifetimes (ADR-0052): `PATCH /api/admin/settings` only
translates the body in and the refusal out (412 or 422), and queues the
coverage jobs after its response. Backup provisioning saves through it with no
coordinators, since the backup coordinator starts or wakes backups itself.
`backup_repository.ensure_workspace_id` still writes through
`workspace_settings.edit_settings` directly: it sits below the save in the
import graph, and the one key it writes sets nothing off.

Settings has two subsections, AI and Template rendering. Template position
limits save through the same PATCH, but only from a confirmation, never on
blur: the page sends the whole `template_positions` section and only the
leaves that differ from the file are written. Before saving, the confirmation
reads `POST /api/admin/settings/template-positions/impact`
(`core/application/template_position_impact.py`), which lists the listings
whose saved positions the candidate limits would refuse and the Marigold
templates that would need model inference to cover them (empty until template
positions PR 7). Nothing is written by that read (ADR-0058).

Shop and Settings share one client save queue, `pages/admin/useSaveQueue.ts`:
revision progression, per-key acknowledgement, failure retention, Retry and
conflict stopping. A key stays failed until a later save of that key succeeds
or the seller chooses what the file will already hold. That unchanged choice
discards the field's failed patch and error without writing or cancelling a
queued save. An unrelated success never reports Saved over a retained failure,
and Retry sends only the failed keys. An unchanged Print on demand choice
uses the same discard path for all three preset keys. An incoming refusal only
adds field errors for keys that still belong to that save. If newer queued
saves supersede every key, status follows those saves and retained failures
rather than offering an empty Retry. Each key's newest
unanswered value, from a field save or Retry,
is `pending`; Shop's listing defaults show it over the saved file, so a newer
choice is compared with what the file will hold. Responses never replace a
newer local edit: each Shop field has one draft owner that its select and Use
it both go through, which drops a draft only on the answer to the save made
from it. Each control also knows whether that anticipated value is still
pending. Matching an unanswered write suppresses a duplicate request without
clearing the draft or changing its save identity; only persisted unchanged
intent may acknowledge the draft without writing. The queue also owns each
retained refused value and its attempt number, whether a field save or Retry
received it. Only change keys identified by the workflow's field-error mapping
are marked refused; other unwritten keys stay independently retryable. A field
compares that refusal using its displayed value key and does not resend it on
blur. A real new edit may try again; network failures
remain retryable on blur. A draft captures its option label as well as its
value, so a refreshed lookup cannot hide an unanswered or refused choice.
Return-policy values encode their full terms and decode independently of the
current lookup when saved or retried. A document-level `__root__` refusal has
no field control: its actionable reason stays in the queue's retained failure
status until that patch is answered or abandoned. Settings renders error
status in its wrapping warning notice. A save whose caller reports and retries
its own failure, the currency dialog's, passes `retain: false` so Retry never
resends it. Such a failure keeps
an earlier successful acknowledgement visible once the queue drains; loading
a file or retaining a new failure clears that acknowledgement. Both panels
discard local state only when a (re)load bumps `loadedVersion`. Initial Shop
and Settings reads ignore answers and errors after their effect is cleaned up,
so development StrictMode replay cannot reset a newer focused draft.
Batch concurrency is 1–8, read at the next dispatch, and lowering it leaves
active runs alone (ADR-0048). Market shares normalize only for display until an
edit saves whole percentages. The server returns the model's Reset defaults.

### Process-local limitations

These are preserved deliberately; the restructure moved them into core without
changing them. The keyed locks of `core/workspace/locks.py` work inside one
process only: through `ListingDocuments.lock` they serialize every `listing.yaml`
edit, proposal record write and listing rename or removal, including the engine's,
and they serialize listing-template writes and mockup-template saves. Etsy token rotation is serialized per resolved token
file across every `TokenStore` in the process, so concurrent Admin requests
rotate an expired grant once; across processes only the `invalid_grant`
re-read protects it. Deployment and AI registries hold runs in
memory. There is no cross-process lock protecting concurrent CLI and server
writes, no shared registry across multiple ASGI workers or servers on one
workspace, and CLI `apply` neither consults nor joins the server's queue.
Atomic file replacement prevents torn files; it does not prevent lost updates.

## Custom designs: orders, timed work, design runs and the extension

The [customizable designs](features/customizable-designs-20261201/plan.md)
feature is being built as a stacked PR series; this section is the target the
stack builds towards, and it states which parts have landed. The
[technical design](features/customizable-designs-20261201/technical-design.md)
holds the detail and ADRs 0063 to 0068 the decisions.

**Custom listings** (landed). A listing's `kind` is `stock` (the default,
today's listings) or `custom`. A custom listing carries a `custom:` block in
`listing.yaml` (`core/config/custom_listing.py`): the style `brief`, the
`style_reference` image, the buyer `questions`, one `proofs` row per proof each
order gets, and the `proof_mockup` template and position. The listing checks
put its problems on the editor's `customisation` tab. Nothing about the
feature runs until a listing has `kind: custom`, and no setting hides it.
`settings.yaml`'s `custom_designs:` section holds the shop-wide reply and
print-anyway hours, revisions, design-run limits and budgets, the order the design
agent tries Kie and Kittl in (written into each run's `budget.json`), the print-file
settings. The Admin
page's Custom designs panel edits the section through the settings save, which writes
only the leaves a save changes. Buyer messages are common copy in
`common-copy/buyer_messages/` whose targets are `buyer-message` and the kinds each serves,
with the shop default for each kind at `default-<kind>.md`; a custom listing's `custom.messages` names a file or holds its
own text per kind, over the shop defaults. `core/application/buyer_messages.py`
resolves an order's text from its listing and fills the order's placeholders and the
listing's question fills; no AI rewrites them. The listing editor's Buyer messages tab
(`core/application/listing_messages.py`) counts each file's users and previews from the
listing's samples. Buyer messages and follow-up messages share one deep module for their
files, `core/application/message_files.py`: a frozen `MessageFamily` per family (its target,
kinds, folder, shop defaults, placeholders, whether a shop default saves, and a created file's
summary) is the only seam, behind which it lists the files serving the family, reads an
unwritten shop default as its packaged copy, saves with a revision check, creates
`<kind>-<n>.md` at the first free number (retrying when another save takes it first), and
writes missing defaults at `setup`. A buyer message file also fills its listing's question
placeholders, so the tab edits through `listing_family(custom)`, the family with those added.

**The orders store**. Every paid receipt is an order, a folder among the app's records,
`.state/orders/<receipt_id>/`, not under `.cache/`, because it is state that lasts
days and must survive restarts (ADR-0063, ADR-0070). It sat at the workspace's top level
before 2026-12-08. `order.json` is the snapshot,
`core/orders/model.py` `Order` (schema 2): the receipt's own fields at the top level
(buyer, items, ship-by, parcels, the Printify order, shipped, delivered and cancelled),
`follow_up` (each follow-up message's state, the replies to the check-in and their reading
turns, the review) and `custom`, the custom part, `None` for a regular order. `events.jsonl`
is the append-only history of what happened to the order (ordered, shipped, delivered,
reviewed and cancelled, status changes, design runs and their versions, warnings, the
app's notes). A custom order keeps the buyer's photo, the versions, the sent proofs, the
print file and each design run's files beside them. What the buyer and the seller said,
and how each message read, is the receipt's conversation's, not the log's (ADR-0069,
*The conversation* below). `core/orders/store.py` stores each paid receipt's validated pydantic `Order` snapshot in
`.state/state.db` (`orders`, with a partial index on `has_custom = 1`) and its append-only
`Event` history in `order_events` with 1-based monotonic `seq` assigned inside `BEGIN IMMEDIATE`
(ADR-0078). Binary attachment folders stay on disk under
`.state/orders/<receipt>/{photo,versions,proofs,print,runs}/`. `load`, `require`, `all`, `save`,
`update` and `upsert` read and write the whole order, and `save` appends to `order_events` each
fact the write makes true (`core/orders/facts.py`) in the same transaction. The `_custom` methods
(`load_custom`, `all_custom`, `update_custom`, `create_custom`, `commit_custom`) read and
write the custom part; `all_custom` queries `WHERE has_custom = 1` without scanning regular orders.
The follow-ups read an order as `FollowUp.of(order)` (`core/follow_ups/model.py`) and write it
back with `follow_up.onto(order)`.
Every status change goes through one transition table,
`core/orders/transitions.py`; nothing else writes `status`, and the store
refuses a status change that comes without its status event. The same table
answers questions (`allows`, `deadline_due`, `blocked_on`, `revisions`), so jobs,
routes and the presentation ask it instead of keeping their own status sets.
`core/orders/events.py` names each event kind as a typed variant: writers build
one, and `Event.body` reads a stored line as one. Old lines keep reading because
a variant keeps keys it doesn't name and a line no variant reads is kept as it
is; nothing rewrites the log but the one-off conversation migration below.
`core/orders/log.py` (`OrderLog`) is the one place that asks the log (the pending
draft, against the conversation's sends; the saved attachments; the last move to a
status; a warning given).
`core/orders/presentation.py` maps the internal states to what the seller
sees (label, tone, Needs you / Waiting / Done, the stepper stage, the Next card,
the Design editor and Mockup dialog locks and the version labels), and
`core/orders/timeline.py` turns the log into its timeline entries, which the receipt's
timeline merges with the conversation and the follow-up (*One receipt* below), so the
API and the UI agree and the UI keeps no rules of its own. The daily `retention` job
(`core/application/orders/retention.py`) clears an order 90 days after it closed on
delivery, or after it was cancelled: it deletes `photo/`, `versions/` and `proofs/` and the one-off product
Printify made for the order, empties every word of the receipt's conversation in place inside
`.state/state.db` (`ConversationStore.redact`: who wrote when, each send's kind and each reading
stay, so a message read again on Etsy is still known), deletes the receipt's files under
`.state/legacy-backup/`, keeps the order row, its events, the run
records and `print/`, sets `buyer_data_deleted_at`, and clears any matching files under
`.state/migrations/`. Historical restic snapshots age out on the normal retention schedule
without `restic rewrite` (ADR-0078).

**The conversation** (`core/conversations/`, ADR-0069, ADR-0078). The buyer's Etsy conversation is
one ordered stream per receipt in `.state/state.db` (`conversations` table, keyed by
`(receipt, seq)` with a partial index on `(receipt, message_id)` for deduplication). A `message` is one Etsy message
either way, kept once by Etsy's message id (the checkout note's id is `checkout`); a `sent`
entry is a send the app recorded, with the kind it drafted, how it learned (the extension
saw it go, or the seller marked it sent by hand with the drafted words) and, for a proof,
the `proofs/<n>/` and versions; a `reading` names the messages it reads in one of two
vocabularies, `custom` (approval, changes, question, note) or `follow_up` (happy,
unhappy, question, unclear), by the AI or the seller. `ConversationStore` is the
module's interface: `load` answers a `Conversation` to ask (a message by id, who spoke
last, a message's latest reading in either vocabulary, the send a message is, the sends
since a time), `append` writes in one `BEGIN IMMEDIATE` transaction what the conversation lacks
(a message already recorded, or a send the extension already reported, is dropped) and links a
seller message read on Etsy to the hand-marked send whose words it is, and `redact` is the
retention job's. Operations take the receipt's `conversation` lock in `core/workspace/locks.py`,
which callers may take while holding the order's lock, never the other way round. The order points
into it by message id and keeps only its own state, so it holds none of the buyer's words.

**Retired migrations** (ADR-0073). The one-off `migrate conversations`, `migrate orders` and
`migrate cache-records` commands that moved a workspace kept before 2026-12-08 to this layout
are gone; they run from the release tagged `workspace-migrations-final`, by hand, before the
app opens such a workspace. The copies the migrations kept in `.state/migrations/` stay, and the retention job still clears a cleared receipt's files from them.

**The scheduler**. `core/application/scheduler.py` runs one APScheduler
`BackgroundScheduler` with an in-memory job store, started in the FastAPI
lifespan after the other services and stopped right after the job gate
(ADR-0067). `create_app` takes a `timed_jobs` factory, called with the
workspace and the app's `ClientFactories`, and none by default, so an app built
in a test starts no thread; `etsy-listings ui` passes `server_jobs`
(`core/application/follow_up_jobs.py`): custom orders' seven
(`core/application/custom_design_jobs.py`: receipt intake, Printify order
status and tracking, deadlines, the design-run queue, print files, blocked-run
retry and retention) and the follow-ups' two (the hourly `follow_ups` sync and
the minutely `follow_up_replies` reading). Each job's last
completed run persists in `.state/schedule.json`. At start a job that never
ran, or whose interval passed while the server was down, runs once (APScheduler
coalesces, so it is once, not once per missed interval); the rest wait out what
is left of theirs. The clock is injected and alone decides what is due, while
APScheduler counts the wait on the wall clock. Every run waits in
`JobGate.wait_admit`, so a backup or restore pauses it; one the stopping gate
drops is not recorded and runs at the next start. A failing job is logged, is
not recorded as completed and runs again on its next interval; the other jobs
are unaffected. A late run still runs once (`misfire_grace_time` is off).
`Scheduler.run_now` runs a job in the caller's thread through the same gate,
after any run of it already going (a lock per job keeps the two apart), and
answers whether it completed. The backup coordinator keeps its own loop.

**Intake**. The `etsy_receipts` job runs `core/application/orders/intake.py`.
It lists the shop's receipts changed since `.state/receipts-sync.json` records
(less an hour's overlap; 30 days on the first run) and takes each paid or
cancelled one in as `.state/orders/<receipt>/order.json` with its items, ship-by date,
parcels, shipment and cancellation (ADR-0070, *One intake*). It finds the
`kind: custom` listings by the Etsy id in their lockfile; a paid receipt with a
transaction on one of them gains the order's custom part: each photo answer is
downloaded from its public `i.etsystatic.com` URL into `photo/<n>.jpg`, then
`transitions.intake` writes `order.json`, which is the commit point. Answers
match our question ids through the Etsy question ids each deploy recorded in
`generated.yaml`, so an order placed before a rewording still matches; an id no
deploy recorded falls back to the question's text, and an answer that matches
nothing is kept in a warning. Intake appends the Order placed event and the
buyer's checkout note, then requests the photo-check run. A receipt that fails
holds the watermark at its own timestamp and is read again; an order a crash
left at `paid` gets what it lacks next run. A cancelled or fully refunded
receipt cancels its order through the transition table, which records
`printify_cancel_needed` when Printify may hold it; one already in production
is flagged to the seller instead.

**Design runs**. Generation, photo checks, edits and print-file fixes run as turns of the
`custom-order-design` skill in T3 Code (ADR-0065), in one thread per order and one per
custom listing's samples. The same order thread takes the reading turns (*One receipt*
below). The T3 CLI has no grouping flag, so each regular or custom order turn asks the
agent to call `t3_thread_group` if the thread is ungrouped. A fixed UUID keeps all such
threads in **Etsy Orders** across projects. Listing samples skip this instruction.
The owner's thread is `thread.json` in its runs folder. `core/clients/t3.py`
runs, through the injected `CliHost`, `t3 thread start <project> - --json` for
the owner's first job and `t3 thread send <thread> - --json` for every later
one (a busy thread queues it as its next turn), both with the brief on stdin and
neither waiting, and `t3 thread show <thread> --json` for the link and whether
a turn is running (`activeRunId`); "No running T3 Code server" means T3 isn't
running. `t3` has no command to stop a thread, so a stopped run leaves its turn
running in T3 Code.
`core/application/orders/design_runs.py` is the queue. Each run is a folder,
`runs/<receipt>-<n>/` with `run.json` (its state), `brief.txt` and
`budget.json` (generations, spend, the version cap and the listing's models),
so the queue is the order folders and nothing is held only in memory. The
`design_runs` job tends every order each minute: a run a previous server left
`running` is watched again once its turn was sent and queued again otherwise, a
run whose order moved on (cancelled on Etsy) is dropped or its watch stopped,
an order in `photo_check` or `generating` with no run in hand gets one, and
queued runs are sent on their own threads while fewer than
`design_runs.max_concurrent` run. Each of those threads polls `thread show`
until the run ends: the agent ends its turn with `etsy-listings design finish`,
and only `timeout_minutes` ends a run whose turn never finishes: a thread idle for
a minute with the run still `running` just notes that the run stays open, since the
agent may be waiting on a render. A finished run appends an `agent_run` event (thread, link,
summary, spend and the versions `add-version` saved) and moves the order on
through the transition table; `finish --asking` leaves it waiting in `asking`
for the seller's answer in the thread, which continues the same run; T3 not
running blocks it (`t3_not_running`, retried by the hourly `blocked_retry`
job); a failed or timed-out run blocks it as `run_failed`, which waits for the
seller's retry.
A custom listing's samples (pretend orders on the Customisation tab) live in
`listings/<name>/samples/<id>/` (`sample.json` with the answers and the latest
run's proofs, the photo, `proofs/`), kept out of the listing's media files.
**Generate** queues one `samples` run, `samples/runs/samples-<listing>-<n>/`,
which the same queue sends into the listing's thread beside order runs
(`core/application/orders/samples.py`); the agent saves each proof with
`add-version --sample`, which replaces the sample's proof from the same model
under the same id and moves the old one to `proofs/history/`, and the run's end
changes no status.
Model providers (Kie, Kittl) live in the skill, not the app
(`.claude/skills/custom-order-design/`): its `kie_designs.py` reserves each
generation in the run's `ledger.jsonl` and refuses one past `budget.json`'s
generations, spend or models, and the run reports the ledger's spend when it
finishes. The agent changes
an order only through `core/application/orders/agent_api.py`, which
`etsy-listings design context|check|add-version|log|print-file|photo-crop|finish|session`
(`cli/design.py`, an HTTP client opening no workspace) reaches over
`/api/design-runs/{run}/…` (`server/api/design_runs.py`), so the server stays
the only writer; nothing there sends a message or touches Printify. Each
write reports what the run did to `core/application/orders/run_outcome.py`, the
one place a run's work (its first version, its photo check, a seller session's
accepted photo, a supplied print file, its end) moves the order through the
transition table, and which says whether a run is still wanted (ADR-0065). `add-version` refuses a model outside the run's `budget.json` and a
run past its version cap, and runs `core/imaging/checks.py` (key colour left,
clear of the edge, 2K), keeping a failure in the version's warning. It then makes the
design print-ready (`core/application/orders/design_files.py`, ADR-0068): upscaled 4x
with realesrgan-ncnn-vulkan (`core/imaging/realesrgan.py`), one design at a time, and cut
off its key colour at the garment's print area (`core/imaging/cutout.py`, which the
etsy-research-design skill's `generate_designs.py` imports). **That file is the only
picture a proof has**: mockups, proofs sent to the buyer and the print file all come from
it, and a design on its key colour is never saved. A run that
stopped to ask still takes writes, since the seller answers in its thread; the
first records `resumed_at`. `photo-crop` saves the crop and the `needs_photo`
sentence on the run, which its end applies through `photo_checked`.
When the seller asks for changes in the thread with no run open, the agent
opens a seller session with `design session <receipt|listing>`: an
`interactive` run the queue never sends, which takes writes under the shop's
per-run spend cap (from its ledger) and no version cap until the app sends its
next job into the thread, the buyer approves or an hour passes with no write;
it then gets one `agent_run` entry with its total cost. Any run's first
version, a session's included, moves an order in `generating` to
`awaiting_review` at once.

**Print files**. The `print_files` job runs
`core/application/orders/fulfilment.py` each minute on every `approved` order
(technical design, *Print files and fulfilment*, step 1). It checks the
approved version with `checks.print_gate_problems`: the print-file checks plus a
semi-transparency share under `custom_designs.print_files.semi_transparent_limit`
(2.5%, which lets engraving hatching through). A passing file becomes
`print/print.png` and the order moves to `finishing`; a failed step blocks it
as `print_file` with the step's sentence, and **Retry now** returns it to
`approved` for the next tick. A `print/supplied.png` from `design print-file`
is checked instead of the version. The upscaler's binary is provisioned like restic (below):
xinntao's v0.2.5.0 release pinned by SHA-256 for Windows, macOS and Linux, each
model file checked against its own digest, installed under
`<home>/.etsy-listings/realesrgan-ncnn-vulkan/` on first use, or named by
`ETSY_LISTINGS_REALESRGAN_BINARY` with its `models/` beside it. It runs through
the `CliHost` and needs a Vulkan GPU: it has no CPU path
(`docs/features/customizable-designs-20261201/upscaler-spike.md`).

**Printify orders and shipping**. The same tick then runs step 2
(`core/application/orders/printify_orders.py`) on every `finishing` order: it
reads the receipt's address with `getShopReceipt`, uploads `print/print.png`,
and creates the Printify order with `external_id` = receipt id, the garment
profile's blueprint and provider (never Printify Choice's pick) and the
upload's `preview_url` as the print area. Nothing calls `send_to_production`:
the seller approves the order in Printify. `printify_create_started` is written
before the create, so a run after a timeout or a crash lists the shop's orders
by external id before creating again. A refusal blocks the order as `printify`;
a timeout or a 5xx leaves it for the next tick. A cancelled order with
`printify_cancel_needed` has its on-hold order cancelled there, and one already
in production is flagged. The hourly `printify_orders` job
(`core/application/orders/shipping.py`) reads each on-hold, in-production and
shipped order's Printify order: the seller's approval moves it to
`in_production`, each distinct tracking number goes to Etsy once with
`createReceiptShipment` and the carrier map (a number the receipt already
shows is recorded, not posted again), and every package delivered closes it.
The Next card's **Approve in Printify** opens the store's order list searched
by Printify's order number, `<store id>.<n>`, since Printify has no
documented per-order page.

**The orders API**. `server/api/orders.py` serves the Custom orders page and
the order page: `GET /api/orders` lists each order with its presentation, the
needs-you count and when `etsy_receipts` last completed, `POST /api/orders/sync`
(**Sync orders**) runs that job now and answers the same list, and
`GET /api/orders/{receipt}` returns the snapshot, the presentation, the log as
stored (`timeline`, which the event stream counts), the receipt's merged timeline
(`entries`) and stepper (`stages`), the order's runs, and from the listing its
questions and proof mockup. The event stream also sends a silent `changed` frame at the
log's position whenever the receipt's conversation grows, so a captured message reloads
the page though it writes no log line. Intake keeps Etsy's expected ship date as
`ship_by`. A finished generate or edit run makes the first version it saved
current. Its actions
change status only through `transitions`: picking the current version
(`version_picked`), *Not right?* on a buyer message, named by its message id
(`reply_classified` again, recorded as a `custom` reading in the conversation),
an edit or generate run with the seller's notes and budget
(`design_runs.request_run`), **Retry now** (`design_runs.retry`, which the
hourly `blocked_retry` shares: a run T3 never started is queued again, a
failed one is replaced by a run with its job, notes and budget), and finishing
a run that stopped to ask and then resumed in its thread, which ends it through
the queue's own end-of-run path on what it saved. The order's own mockup is a
plain snapshot update, locked once approved and while blocked. The queue's
minute tick starts any run these queue. `GET /api/orders/{receipt}/events` is
`sse.event_stream` over the events log, polled five times a second; a frame's
id is the event's place in the log, so `Last-Event-ID` replays the rest and
`?heard=` (the page's `conversation_entries`) tells of messages since, and
the stream ends once the order is cancelled (`transitions.finished`; a delivered
custom order's carries on with its follow-up). Each version
`add-version` saves and each `log` line is also an `app` event with `run` and
`step`, so a run's progress reaches the page while it works.
`GET /api/files/orders/{receipt}/{path}` (with `?thumbnail=1` for the small one) serves
pictures under the order's `photo/`, `versions/` and `print/` only (`Workspace.order_image`).

**The order pages**. `/orders` (`CustomOrdersPage`) and `/orders/:receipt`
(`OrderPage`, parts in `src/ui/src/pages/orders/`) read the orders API. The
order page follows its order's stream from the last event it loaded and loads
the page again on each event, numbering loads so a slow answer never replaces
a newer one. An event, or an action the page took, announces that the orders
changed, and the list and the nav's needs-you badge (`useOrderList`) load again
then, whenever the window regains focus, and every ten seconds while an
approved message is on its way, since the extension reports to the server
alone. An event stream (`api/sse.ts`) closes when the browser puts its page in
the back/forward cache and resumes from its last event when the page returns:
held open, six such pages would take every connection Chrome allows the app.
**Send** approves the message at the timeline's end for the extension
(ADR-0080).

**The mockup picker**. `src/ui/src/mockups/` holds what the Listing Images
tab shares with the custom-design screens: `TemplateLocator` and
`TemplateRow` (label search, "N of M templates", a template's row) and
`PreviewPane` (the preview with *Adjust position*, driven by
`usePositioning`, which edits a positions map through a callback rather than
a listing). `MockupPicker` composes them for a listing's proof mockup and an
order's own mockup; its value has the shape of `ProofMockup`, so `null` in
order mode is the listing's. Its pictures come from `GET /api/mockup-preview`
(`server/api/mockup_previews.py`): one design file, named by its workspace
path and allowed only where `Workspace.mockup_design` says (an order's
`photo/` and `versions/` through `order_image`, or a listing's own images,
where its samples live), on a template at a colour
and a `template_positions`-shaped position, through `saved_scene`; `/artwork`
serves the file as Position mode draws it under a drag.

**The Chrome extension** (`src/browser-extension/chrome/`, its own npm package). A local
client of the app (ADR-0066): its service worker is the only part that talks to the app,
unauthenticated like the rest of the app, through `/api/extension/*`, typed from the SPA's
generated OpenAPI schema so a changed endpoint breaks its type check. Every Etsy selector
is in `src/etsy/selectors.ts`. The content script renders the panel in a shadow root on a
conversation; *Insert proof* attaches through Etsy's file input and fills the reply box,
and the seller presses Send. A message the seller approved on the order's timeline is sent by
the extension itself (ADR-0080): the per-minute send-watch poll lists the app's outbox, the
worker claims one, decides once which Etsy page it goes from (`sendPlace` in `etsy/send.ts`:
the buyer's conversation, the order's *Update ship by date* dialog, or before the buyer has a
conversation the order drawer's *Message buyer*, which opens a reply box there) and opens that
page in a background tab. The content script there (`content/outbox.ts`) hands the job to the
**send run** (`runSend` in `etsy/send.ts`), which owns the order of steps on every page: the
page must name the order; nothing is pressed when the page already shows the words went since
the approval, or when this claim was pressed before; the worker notes the press, then the run
presses once and waits for Etsy's answer. The three pages are adapters (`etsy/send-pages.ts`)
that find the order, fill the message in and read the answer; only the run presses. The press
is noted in the worker's outbox task, keyed by the claim (`chrome.storage.local`), not in the
tab's `sessionStorage`: Etsy's own scripts share and can clear the page's storage, the
worker's write lands before the tab is told it may press, and the same record tells a tab that
went quiet after a press (maybe sent) from one that never pressed (not sent). A reload hands
the tab its job again, marked pressed: the conversation counts it sent when the thread shows
the words, and the dialog and the drawer, which can't tell, report *maybe sent*. The tab
reports the message it reads back, with the claim's token, to `/outbox/{receipt}/sent`, which
moves the order as the approved kind; the conversation's next read places a message sent from
the drawer. Which app goes with which Etsy pages is decided in one place, the **shop**
(`background/shop.ts`): an app, the Etsy pages it acts on, its running send and its own hold
on reloading, always together. A tab or a poll resolves to a shop or to none, never to an
app without its pages. The app says whether it is a buyer simulator (`/version`'s
`simulator`); one that doesn't say, or doesn't answer, has no shop and nothing is sent for
it, because a simulator holds a copy of the real orders and a guess could message a real
buyer. A simulator's app is paired only with its own Etsy-shaped pages (the drawer, the reply
box and the *Update ship by date* dialog): an etsy.com tab has no shop while the seller's app
is a simulator, and a simulator page whose app says it is the real shop has none either. The
minute poll sends for the seller's app and for a simulator whose page Chrome showed in the
last twelve hours, each shop with its own outbox task. A send's tab finds the shop that
opened it from the worker's record of that tab, so its report is kept while the app
restarts. The next capture reports a seller message the worker hasn't
seen to `/sent`, with the inserted kind, before posting the thread to `/messages`. The
hourly check follows inbox pages in a background tab, captures read and unread conversations
through the latest order date shown on each thread, and restores any unread marks it found.
Each capture supplies Etsy's message order and the timestamps Etsy exposed. The conversation
store appends an order observation when its reconciled state changes. Overlapping IDs let a
later capture insert messages it found further back without duplicating saved messages. A
scan verifies the order through the receipt date only when it found the saved messages in
that range. The timeline preserves Etsy's sequence and uses known times to place order
events around it. An undated message displays **Time unavailable**. When a capture includes
the delivered check-in, its position identifies the replies that follow it.
`scripts/frontend_gate.py build` builds it after the SPA (`scripts/build_extension.py`:
Vite into a staging folder, stamped, swapped into the install folder; never on CI), and
the worker reloads itself when `/api/extension/version` differs from its manifest.

**The extension API** (`server/api/extension.py`). `GET /api/extension/version`
reads the built extension's stamp from its install folder
(`core/browser_extension.py`: `~/.etsy-listings/browser-extension/chrome`, a
`create_app(extension_dir=…)` seam for tests), and every other route refuses a
request whose `X-Extension-Version` differs with 409, so a stale extension
reloads instead of writing. CORS allows only the pinned extension origin.
`GET /api/extension/orders/{receipt}` is the panel: the message *Insert* fills
(the kind the Next card handed off in the Etsy URL's `#studio-assist=<kind>`,
else a drafted reminder or printing notice not yet sent, else the status's),
the design and proof-mockup URLs, and the buyer's latest reply as the app read
it (`core/application/receipts/panel.py`, see *One receipt* below). `POST /messages` records captured
messages in the receipt's conversation once by Etsy message id; the reading job reads a new
buyer message and the classifier places a new seller message (*One receipt* below).
`orders/buyer_replies.py` applies a custom reading, the reading turn's or the seller's
*Not right?*: the reply transition and, for changes within the free revisions, an `edit`
run on the change notes. It asks for runs through a small `ReplyRuns` port that
`design_runs.QueuedReplyRuns` fills, so its tests need no T3 Code or queue threads. A
reading is a conversation entry naming the messages by id, since messages are never
rewritten. `POST /sent` reports a send, which the classifier gives its kind: a proof runs
`proof_sent` from Etsy's send time and keeps `proofs/<n>/` (`orders/proofs.py`). `POST /health`
keeps the last capture report in `.state/extension-health.json` and raises an
alert when a capture read nothing, which `GET /api/orders` carries to the Custom
orders page. The `deadlines` job
(`orders/deadlines.py`) drafts the reminder at the stated reply time and
approves the latest proof with a printing notice at the print-anyway time.

## Order follow-ups

Every order, stock or custom, has its follow-up: the order's `follow_up` part with the
order's own fields, read as a `FollowUp` (`core/follow_ups/`: the view's model,
`progress`, the pure rules over the follow-up and its replies for which message is due, the
group, the status and its Next sentence and the three steps, and `replies`, the replies to
the check-in as the conversation holds them). The follow-up keeps each message's sent or
skipped state with its Etsy message id, the review, and for each reply to the check-in
only its message id and the reading turns sent for it; the words and the readings are the
conversation's (ADR-0069, ADR-0070). The receipts job writes the receipt's own facts
(`orders/receipt_fields.py`). `core/application/follow_ups/` holds the hourly sync
(Printify `orders_since` for held orders, deliveries and a regular order's Printify order,
Etsy reviews; each step fails alone and `.state/follow-ups-sync.json` keeps the last
error), the seller's actions and the views. The receipt module below captures the replies
and the one reading job reads them (*One receipt* below). Message text is
a common-copy file per message, `common-copy/follow_up_messages/<kind>.md`
(target `follow-up-message`), as custom orders' buyer messages are; `setup` copies
the packaged defaults in `core/application/resources/follow_up_messages/`, which
stand in until a file exists (`follow_ups/templates.py`, the family's `message_files` configuration). `settings.yaml`'s
`follow_ups` section keeps which file each message uses (`ref`, any common-copy
file targeting `follow-up-message` and the kind), whether each is sent, the
check-in's delay and the signature. Drafts are filled by custom orders' `fill_segments`.
There is no page of their own: `server/api/order_list.py` lists them on the
Orders page with the custom orders (`core/follow_ups/progress.py` gives each
follow-up a typed standing, which sets its group and tone, with its label as
display copy; a custom order lists by its follow-ups once it ships), and `server/api/follow_ups.py` serves one order's follow-ups to its
order page, with the seller's actions and the Follow-up messages tab. The
extension routes serve a follow-up's panel, capture and sends through the
receipt module below; a capture also records the conversation's id, which a
phone opens in the Sell on Etsy app. Nothing sends on Etsy.
The spec is [order follow-ups](features/order-follow-ups-20261204/spec.md).

**One receipt** (`core/application/receipts/`). An order can have a custom part and
always has a follow-up, so one deep module owns the choice between them:
a small interface (`load`, `is_custom`, `receipt_shown`, `listed`, `waiting_on_seller`,
`panel`, `record_sent`, `record_captured`) is the seam every adapter (the extension
routes, the Orders page, the order page, the simulator's inbox) crosses instead
of deciding, which keeps the handover rule in one place. `receipt.py` loads the order and
the receipt's conversation once: the receipt is custom exactly when its order has a custom
part, and its **phase** is `follow_ups` once the custom part, if any, is shipped or closed,
else `custom`. `shown.py` is the read model, the one place a page or list asks how a
receipt is shown: `receipt_shown` answers one `ReceiptShown`, `listed` every receipt and
`waiting_on_seller` those whose group is *Needs you* (the extension popup's *Waiting on
you* list and the push). Behind it the phase picks the record (`present` for the custom
part, `progress` and the due message's draft for the follow-up), settings and the shop
currency load once per read, however many receipts it lists, and the follow-up's view,
the timeline and the thread link are worked out only when a caller asks. A
`ReceiptShown` answers the status (group, tone, label, Next), the custom part's Next card
while it owns the receipt (`card`) or the follow-up's view once that does (`followed`),
the custom part's `presentation` and the follow-up's view in either phase for their own
pages, the stepper (`stages`), the timeline (`entries`), the thread link and the asking
card. An unplaced seller message turns any receipt's status into *What was this message?*
and puts it in *Needs you*. Its `next_step` also says what to do about the order's message
(`StepMessage`): `review` it at the timeline's end, `hand_off` to Etsy when the order page
drafted nothing, `wait` while an approved one is on its way, or `settle` one that failed for
good, with the review button's words, the line for where the send is and a failure's error.
The approved message wins over the step's own, so a failed send shows beside any step. The
Orders list reads no drafts and takes a message the step sends as drafted whenever its kind is
known; the order page passes its draft (`next_step_beside`). The Next card, the Orders row, the
phone's swipe and the ship-by card (`ship_by_held`) draw that answer and keep no rule of their
own. The routes for the Orders list, the order page and the
follow-up page, the extension and the simulator only translate it to their HTTP models. `sendable.py` is the one answer to what the seller may send now, which the
panel and the classifier both read so they never disagree: the message due (a reminder or
printing notice the deadlines job drafted, else the one the custom part's status allows,
`transitions.message_allowed`, which also fills the Next card's Etsy button; after shipping,
the follow-up due), every message the order could send (`could`), and the kind *Insert*
fills after a hand-off (`inserts`): a handed-off follow-up beats the one due until it is
sent, a custom order's message can always go again, and no proof kind goes without a
version to attach. `panel.py` builds one panel model for both records: the phase picks
the record, except that a handed-off follow-up kind shows the follow-up and a
handed-off custom-order kind the custom order whenever the receipt has that
record. `reports.py` routes what
the extension reports: every message into the conversation once, whatever the phase. A
capture is one pass under the order's lock: it appends the new messages, places each new
seller message, records Etsy's order, then reads the phase and lets the vocabularies claim
the buyer messages they read as reading turns (`vocabularies.claimed`).
`sent.py` gives every seller message its kind with one classifier, whichever way the app
heard of it (the extension's `/sent` report or a captured message): the kinds the order
could send now (`candidates`, from `sendable`), then the kind the seller inserted while the
panel would insert it, else the draft the words match best (`classify`); `apply_sent` is the one place a kind moves the order (a follow-up
message marked sent, a custom message through `orders/proofs.py`, the seller's own words
recorded). `readings.py` is the one reading job (`follow_up_replies`, every minute): each
unread buyer reply, and each seller message the classifier couldn't place, goes as a turn
into the order's one T3 Code thread, started for an order that has none, and the agent
answers with `etsy-listings design reading <receipt> <message> <value>`.
`vocabularies.py` holds the
three vocabularies: the custom one before shipping, the follow-up's after, and the
message kinds for a seller message. Each says which captured messages it claims and which
of its turns it reads now. The order's turns change only through its own methods
(`with_turns_added`, `with_turns_replaced`, `with_turn`), each within one vocabulary, so a
writer never drops another vocabulary's turns. A turn with no answer is sent again after 20 minutes,
three times at most; then the seller answers on the Next card (*What was this message?*
for a seller message) and the extension lists the order as waiting on them.
`timeline.py` builds the receipt's one timeline from the order's log and the
conversation, each message once by its id, tagged with its kind, with its reading in
either vocabulary and, for a reply to the check-in, the order's T3 Code thread; a
hand-marked send shows its drafted words until the extension reads the message. `stages.py` builds the stepper's stages, which `shown.py` composes: the custom order's
five stages, then the follow-up's from Delivered on once the receipt is in its follow-ups
phase; a regular order's are the follow-up's. `OrderPage.entries`, `OrderPage.stages` and
`OrderRow.stages` serve them, so the SPA only lays them out. `OrderPage` is one payload for
every receipt, with its `custom` part (or `null`) and its `follow_up` part, and every order
page action answers with it (ADR-0074). Each stage carries a short note and its date when the
record has them (the proof count, Printify, the carrier, the check-in, the review's stars),
for the stage's hover card. The HTTP rows carry the phase
(`OrderRow.phase`, `OrderPage.phase`, the simulator's `ConversationSummary.phase`)
so the SPA never re-derives the handover from a status.

## Push notifications

`core/push/` sends Declarative Web Push to the seller's iPhone, signed with the server's own
VAPID key (ADR-0072, ADR-0078; the [technical design](features/push-notifications-20261208/technical-design.md)
has the detail). Its records live in `.state/state.db`:

- `push_keys`: the VAPID key pair, made on first use (`keys.py`). Losing it orphans every
  subscription; each iPhone then turns on again.
- `push_devices`: the subscribed devices (`devices.py`), one per unique push endpoint, with the
  HTTPS origin each subscribed on. A 404 or 410 from the push service removes the device.
- `push_notified`: what the notifier last pushed about (`notifier.py`): the needs-you orders,
  the open alerts and the day of the last roll-up.

The `push` timed job (`core/application/push_jobs.py`) runs `Notifier.check` every minute and
compares what needs the seller now with `push_notified`, so restarts, the clock and desktop
changes all push the same way. `create_app` takes the sender: `hosting.serve` passes
`WebPushSender`, the simulator `NoSender` unless started with `--push`. The simulator's
workspace copy exports only `batches`, `batch_rows` and `proposals` into its `state.db`, so it
generates its own key and keeps no real devices.
`server/api/push.py` stores and tests devices; the SPA's side is `src/ui/src/push/` and
`src/ui/public/sw.js`. The phone reaches the live app through Tailscale Serve
([guide](guides/iphone-notifications.md)).

## Performance timings

`core/telemetry` records timings to `.cache/telemetry/telemetry.db` (ADR-0076); `hosting.timings`
turns it on for the server and the simulator, and nothing records in the CLI or in tests.
`RequestTiming`, the outermost middleware, makes each request a span, and the spans and tallies
inside it find it through a context variable. `Deployments`' worker and the scheduler open one for
each run and job. `src/ui/src/telemetry/` times page views, resources, waits inside a page
and slow presses, and posts them to `/api/telemetry`. The [guide](guides/performance-timings.md) has the schema and queries.
`core/performance_dashboard` installs Grafana and runs it on that file for
`etsy-listings perf-dashboard` (ADR-0077).

## Workspace references and media ownership

`Workspace.discover()` honors an explicit root, then `ETSY_LISTINGS_ROOT`, then
walks upward for `shop.yaml`; user data belongs outside the application checkout.

### SQLite workspace storage (`core/workspace/sqlite.py`)

Derived metadata caches and operational records live in two stdlib `sqlite3` databases opened
only through `core/workspace/sqlite.py` (ADR-0078). Both run in WAL mode with
`busy_timeout = 5000`, `foreign_keys = ON`, explicit `BEGIN IMMEDIATE` write transactions,
versioned `PRAGMA user_version` migrations, and thread-local connection tracking with explicit
`close_workspace_dbs` / `close_all_dbs` teardown so Windows can unlink temporary workspaces.

| Database | Durability & backup | Holds |
|---|---|---|
| `.cache/cache.db` | Disposable (`synchronous = OFF`), auto-recreated on corruption, excluded from restic | Stat-stamped `listing_index` + `listing_index_deps` (including `lead_picture_json`), `design_backdrops`, `template_swatches`, `pixel_digests`, `fit_digests`, `printify_catalog`, `market_search`, `market_stats`, `market_snapshots` |
| `.state/state.db` | Crash-safe (`synchronous = FULL`), never auto-deleted on corruption, snapshotted via `sqlite3.backup()` to `.state/state.snapshot.db` before restic | `meta`, `kv_state` (`schedule`, `receipts_sync`, `intake_health`, `follow_ups_sync`, `extension_health`, `send_watch`), `push_keys`, `push_devices`, `push_notified`, `batches`, `batch_rows`, `proposals`, `orders`, `order_events`, `conversations` |

Seller-edited YAML, `state.lock.json`, and all binary assets stay as plain files on disk.
On first open against a restored workspace containing `.state/state.snapshot.db` and no
`.state/state.db`, `state_db()` atomically promotes the snapshot into `.state/state.db`.

`core/application/state_import.py` (`ensure_state_imported`) runs at the start of the FastAPI
lifespan and before CLI commands that touch `state.db` (`apply`, `backup run`). When
`meta['legacy_imported']` is absent and legacy `.state/` JSON/JSONL files exist, it imports every
record in one `BEGIN IMMEDIATE` transaction and moves the legacy files into
`.state/legacy-backup/<UTC-timestamp>/` only after commit, leaving binary folders
(`.state/orders/<receipt>/{photo,versions,proofs,print,runs}/`, `.state/batches/<id>/`) in place.
Subsequent startups take the `meta['legacy_imported']` fast path without scanning the filesystem.
Each start also stores the market research an older app saved in `.cache/market/snapshots/`, because
nothing fetches it again until the seller asks, and renames that folder `snapshots-imported`. The
other caches start empty and refill.
A file is archived only when every complete record in it was stored. One that won't parse, or whose
rows `state.db` already holds, stays in place, and `meta['legacy_import_kept']` makes every start
log it as an error. A file or folder that can't be read aborts the import, so the next start
retries. `meta['legacy_archive_pending']` commits with the rows and lists the files to move, so a
start after a crash during archiving finishes the moves. A second process waits up to a minute for
the first one's import.
The layout includes garment/pricing profiles, common media/copy, test designs,
prompts, listing templates and `settings.yaml` as well as the original listing,
design and mockup directories. Cache accessors cover catalog data, renders,
previews, market evidence and staging sessions; proposals, batch records and the push
notifications' key, devices and state (`.state/push/`) are in `.state/` (ADR-0071).

File references without a prefix resolve from the workspace root. `./` resolves
from the owning listing or listing-template directory; subdirectories are
allowed, while absolute paths, backslashes and `..` segments are refused
(ADR-0046). Reference resolution checks the resolved target against the root.
One interpreter serves every owner (a listing, a listing template, and a
template frozen into a staging session or batch, whose `./` is the frozen copy
and whose bare refs stay live), so a template's refs mean the same once it
becomes a listing. The editor's unnamed draft resolves against a stand-in
listing directory at the same depth: a workspace-rooted ref lands on the same
file, and a `./` ref finds nothing, since a listing with no directory has no
files of its own. Picture endpoints serve only images and videos whose
resolved path is inside the directory asked of, never the `listing.yaml`,
`template.yaml` or lockfile beside them. A listing template's own files are
the ones under its `assets/`, where Save as listing template puts them.
Layout names are validated as single segments, but not all layout accessors
check symlink/junction containment; that remaining gap is audit finding F02.

The ordered `media` gallery combines explicit rendered scenes with image/video
file references (ADR-0045). Images use content hashes and an ordered remote-id
manifest; variation images use the configured template (ADR-0030, ADR-0031).
The video stage follows images because attachment position depends on image
count. PyAV facts feed shared local video checks before original bytes are
uploaded; vendor slot/budget refusals remain distinct from local validation.
Printify creates the Etsy draft; Etsy stages then own copy, image and video
updates. A run that opts in to publishing appends `etsy_activate`
last, which activates a new or still-draft listing once no earlier stage is
blocked (deploy spec §12). Selective publish flags and field ownership prevent Printify from
overwriting Etsy-owned content (ADR-0001, ADR-0021).

## Invariants

These are the things that are easy to break by accident and expensive to notice
later. Each traces to a decision.

### Engine and stages

- **Only `core/engine` computes a diff.** The CLI renderer and the server's
  serialiser both consume `Plan` / `StagePlan` / `Change` objects. Neither may
  compare states itself — that is what makes the CLI and browser enforce
  identical rules (ADR-0008).
- **Only `core/engine` runs a run.** The same rule, one level up: reading a
  listing's lockfile, planning it, executing it, writing the lockfile back and
  carrying on past a failure all live in `core/engine/run.py`, behind
  `plan_listings` / `apply_listings`. An entry point or coordinator supplies
  the listings and handles the resulting `RunReport` or events; the deployment
  executor drives these same functions rather than a second execution path.
  Read-only status queries go through `core/engine/status.py`, which decodes
  remote identities and applied lifecycle so stage persistence stays out of
  application and server code. The engine also exports `build_plan` /
  `execute` for callers owning an individual lockfile, without moving stage
  execution into those callers.
- **A mockup template's name is a reference, so a rename moves every holder.**
  `core/application/template_rename.py` owns the list: the directory, frozen
  batch documents, listing templates, garment profiles, listings, their render
  and preview caches and the preparation queue's records. Etsy image refs are
  stable gallery entry ids and hold no template name. A new place that stores
  a template's name joins that list.
- **Only the lockfile merges a lockfile.** `Lockfile.fold()` owns the
  replace-versus-merge rules for all four axes, `applied_for()` owns the
  per-stage lookup and `parse_applied_for()` owns the decode. A stage returns
  a `StageApplyResult` and never touches the file; `execute` decides only
  which stages run, in what order.
- **A stage's applied document is a type, not a dict — and the stage does not
  decode it.** The lockfile stores it as JSON; `build_plan` hands `plan()` the
  model the stage declared in `applied_model` (`RenderApplied`,
  `AppliedProduct`). A stage that reads its own document with
  `applied.get("title")` ends up spelling the key names again in every
  function that touches them. Decoding answers `None` for both "never
  applied" and "will not decode", because a document we cannot read is one we
  cannot prove the live state matches. **Every question a stage is asked gets
  it**, `apply()` included. That rule is the lockfile's precisely because it
  was two stages' and they disagreed: one caught `ValidationError` and
  answered `None`, the other indexed the dict and raised `KeyError`, which is
  not a `UserFacingError` and so ended a whole `--all` batch.
- **A refusal is `Blocked`, whichever question produced it.** One vocabulary for
  "this cannot run", reaching the plan two ways because a refusal has two
  moments. A **pre-flight** refusal — no shop configured, copy still a
  sentinel, a design too small — is `desired()` returning `Blocked`, before a
  document exists for a run that was never going to happen. A refusal only the
  live state can prove — a retail price below Printify's cost, which needs
  `variants[].cost` and therefore cannot be known before `read_live` (ADR-0020's
  amendment) — is `plan()` returning `Verdict.refused(...)`, which the engine
  turns into the same `StagePlan.blocked`. Neither may raise, and a stage still
  never names itself. What is forbidden is the third shape: a stage that will
  not run reporting a `reason` instead. `format_plan` prints a reason only for
  stages that *do* run, so a listing priced under cost skipped `publish` in
  silence, under a plan reading "No changes."
  Missing render templates/photos, template-kind colour mismatches and
  unresolved artwork use shared config checks and return `Blocked`. Template
  load failures are adapted to the same stage refusal. Artwork that cannot
  resolve — no design, an unclassified colour, an empty light/dark slot, a
  colourless `single` scene in light/dark mode, a design ref naming no file —
  is refused through `gates.check_artwork` and `gates.resolved_design`; no
  artwork configuration raises out of a stage (`ADR-0053`).
- **One rule behind that vocabulary, not one per reader.**
  `core/config/listing_validation.py` owns every local refusal about a
  listing — predicate, message and all — and `core/engine/stages/gates.py` is
  the adapter that turns one into a `Blocked` for a stage, exactly as
  `Issue`'s tab and severity turn one into a line in the editor's banner.
  These were once two modules and the garment-profile rule diverged:
  `.strip()` on the engine's side, a bare truth test on the editor's, so a
  `garment_profile: " "` passed `plan` and failed the banner about the same
  file. A new local refusal is a check function there and nothing else.
  Application operations apply these rules rather than restating them. The
  variation-template membership check is still duplicated in
  `EtsyMediaStage.desired()` (F15).
- **A check reads the workspace through `WorkspaceFacts`, gathered once.**
  `check_listing` takes no workspace, but currently opens design images through
  `check_design_resolution`; full purity is an unmet contract (F04). Build one
  `WorkspaceFacts` where a request begins and hand it down; never load a
  profile or a template config beside a check (each listings-table row used to
  re-parse the entire template catalogue). A reader that needs only garment
  profiles, settings or videos uses `WorkspaceFacts.for_files`, which walks no
  template folder. Simultaneous `gather` calls for one workspace share one
  template walk that started after each of them arrived, so coalescing never
  hides an edit made on disk before the call.
- **T3 Code's answer that a project exists is reused for 30 seconds, and only
  that answer.** `T3Projects.lookup` keeps `found` per host and project;
  `missing` and `unknown` are asked again every time, so a project just added
  or T3 Code just started shows at once. Starting an AI run and saving
  `settings.yaml` forget every kept answer, so a run never starts on a stale
  `found`.
- **`will_run` is derived from a reason, never computed beside one.** Two
  expressions of one rule are how a stage comes to run while reporting nothing
  to do.
- **`apply` is strictly sequential.** The current planner also walks stages
  in pipeline order, and the deployment coordinator has exactly one worker.
  The original read-only fan-out design (`ADR-0009`) is not implemented; it is
  not permission to parallelise writes.
- **`plan` checks two things, not one: would the output differ, and is the
  output still there.** The render cache is gitignored and fully derivable, so
  it is a directory users delete. A stage's `read_live()` is called even when
  `local` is true — `local` means "no *remote* state", so no drift reporting
  and no thread-pool fan-out, not "reads nothing" (`ADR-0007`).

### Hashing

- **A hashed document must not depend on the order its inputs happened to
  arrive in.** Sort unordered collections before hashing; preserve intentional
  gallery order and compositing layer order. Variant ids reached
  `print_areas[].variant_ids` in the order a listing wrote `colors:`, so
  reordering that list changed `input_hash` and re-applied a product nothing
  about which had changed.
- **Nothing volatile enters a deployment input hash.** No timestamps, absolute
  paths, raw model responses or `tool_version`. The aggregate lockfile hash
  includes only its `applied` subtree via `canonical_hash()`; volatile bookkeeping
  stays outside it. Violating this makes every run show a spurious diff.
  `canonical_hash()` is also reused for render-input/scene
  payloads and review fingerprints; those are distinct from the aggregate
  lockfile input hash. Accepted AI copy is ordinary saved listing content;
  raw provider responses and proposal metadata are not deployment inputs.
- **Paths inside hashed content are workspace-relative and forward-slashed.**
  Non-negotiable on Windows, where the same content would otherwise hash
  differently than on Linux.
- **Two hash axes, not one.** `input_hash` decides whether to re-render;
  `outputs` (per-file) decides whether to re-upload. Collapsing them breaks the
  library-upgrade case described above.

### Rendering

A mockup gallery entry has a stable id assigned by `ListingDocuments` on every
write; listing templates omit ids until materialized. Etsy image manifests and
colour swatches use that id, so changing an entry's sample replaces its image in
place. Custom scenes include the entry's sample in their key
(`template/colour/sample-proof`); identical scenes share a render. Stock keys and
render hashes stay unchanged, including when an entry retains a sample choice.
Listing previews look up the saved entry by its id; the Images tab keeps each
entry's sample choice and saved preview signature separate.

- **A listing's template position is absolute mockup geometry.**
  `config.template_positions` reuses `render.config.BoundingBox`; a single or
  colour-matrix template has one box, a multiple template a map by placement
  ID. `render.positions` composes and fits similarities in the template box's
  rectified frame (its unit square scaled to its mean side lengths, so a tilt
  is a rigid rotation) through its homography, with a maximum photo-pixel corner residual.
  `config.listing_validation.check_template_positions` owns the refusals and
  receives the current templates and `Settings.template_positions` limits.
  Recalibration and limits edits never rewrite listing corners, and `plan`
  refuses rather than clamps. Marigold positions remain unsupported until the
  spike-gated implementation (ADR-0058; template positions plan PR 7).
- **A Photo warp layer renders at its effective box.** That is the listing's
  stored box for the template or placement, else the template's own:
  `config.template_positions.layer_boxes` feeds `render.config.scene_layers`,
  so the box is in the hashed `RenderConfig` and only scenes it moves go stale.
  The scene preview and save-time warm-up read the same saved boxes through
  `application.listing_reads.listing_scenes`. Swatches keep sampling the
  template's box, since they read garment colour, not print (plan PR 3).
- **Render passes are pure.** No I/O, no globals, no clock. Inputs are ndarrays
  and frozen config. This is what makes both the hash and the goldens meaningful
  (`ADR-0012`). Request caches stay in `server`, never in `core/render`.
- **Geometric resampling specifies interpolation and border behavior.**
  `warpPerspective` uses `flags` and `borderMode`; `remap` uses `interpolation`
  and `borderMode`; Sobel/GaussianBlur specify `borderType`. Calls such as
  `cvtColor` and `getPerspectiveTransform` have different contracts and do not
  take those keywords. `tests/core/unit/test_no_bare_cv2.py` checks the
  applicable render calls.
- **One function decides which file a garment colour prints.**
  `core/config/artwork.py` (`ADR-0053`) is pure: `resolve(design, colour,
  tones)` answers a colour's own `design[colour]`, then in light/dark mode the
  `on-light`/`on-dark` slot by the garment profile's tone, then `default`, or
  says why it cannot. Listing validation, the render stage (per layer, by the
  colour the layer depicts), the Printify stage (per enabled colour) and the
  AI workflow (`representative`) all ask it; nothing else restates the rule.
  Templates choose no artwork. An artwork group — a render layer's design
  identity, a Printify print area — is the resolved file's **content hash**,
  so renaming a file or reshaping `design:` without changing what any garment
  prints plans nothing. `design:` is always a map.
- **Rendering is driven purely by `media`.** A scene renders only if some
  `media` entry references it — `listing.colors` drives which Printify
  variants sell, not which photos get rendered.
- **A template is exactly one of three kinds — never a mix.** `kind:
  colour-matrix | multiple | single`, a discriminated union (`ADR-0014`). **No
  garment-profile-level registry of listing templates** — a template lives
  purely in `mockup-templates/{name}/`, and any listing may reference any of
  them. A listing's `media:` always names `{template, colour?}` explicitly —
  there is no default template and no bare-colour shorthand (`ADR-0015`).
  `GarmentProfile.preview_template` is the one exception: a single
  `colour-matrix` template the editor uses to judge colours, not a `media:`
  default.
- **`colour-matrix`-kind mockup filename = slugified Printify colour name.**
  Convention, not a mapping table. A sparse `exceptions.yaml` handles what
  will not slugify (ADR-0004). When nothing matches exactly, `template_base_image`
  falls back to a filename ending in the slug's hyphen segments — but only if
  exactly one photo in the directory qualifies; two candidates is refused, not
  guessed at. That fallback is lookup-only: `template_colours` still reports
  a non-matching filename as its own name, since deriving a colour from an
  unknown shared prefix (enumeration) isn't the same question as matching a
  known slug against one (lookup). `multiple`- and `single`-kind templates use a
  fixed `scene.png` instead (ADR-0014). **The browser is never told this rule**;
  it is served the answer. `TemplateSummary.photos` carries each scene's real
  workspace-relative path, resolved through `Workspace.scene_photo`, because the
  editor's caption used to compose one from the convention and so named a
  missing file for exactly the pack the fallback exists for.

### Workspace, credentials and prompts

- **Only `core/workspace` knows the directory layout — including how to *list*
  one.** Everything else asks for `workspace.lock_file(name)` rather than
  joining `listings/<name>/state.lock.json`, and for
  `workspace.template_photos(name)` rather than globbing
  `mockup-templates/<name>/*.png`. Reading is the same: `load_listing`,
  `load_garment_profile`, `load_pricing_plan` and `load_exceptions` open the
  tree's files, so no caller runs its own `yaml.safe_load` on a path it
  assembled. Two rules enforce it: `resolve()` rejects
  paths escaping the root (`ADR-0013`), and the layout accessors reject any
  name that is not a single path segment. Together they keep the server's
  endpoints safe — template names arrive from URLs — so this is a security
  boundary, not a tidiness rule. A new path-taking CLI option, endpoint or
  application operation goes through them, and so does a new `glob`.
  `Workspace.prune_previews` owns stale-preview enumeration and removal;
  `relative_path` serializes paths for HTTP.
- **Every `listing.yaml` write goes through `ListingDocuments`.** The editor's
  patch, an AI brief, a delete mark, an apply consuming `renew`, batch creation
  and `new` all read, change and write under the listing's lock, through the
  retrying reader and an atomic replace. The same lock guards the listing's
  proposal record and its rename or removal (`core/listing_artifacts.py`), so
  there is no lock order to get wrong. "Is there a listing?" (`exists`) and
  "may a new listing take this name?" (`is_free`) are answered there and
  nowhere else.
- **A lock on something the workspace keys by name comes from
  `core/workspace/locks.py`.** `hold(workspace, domain, *names)` covers the
  three domains, `listing`, `mockup-template` and `listing-template`, with one
  rule set: reentrant, keyed by the resolved and casefolded directory the name
  becomes (so per workspace root, case-insensitive, and shared by in-workspace
  aliases), several names taken in sorted order, and a bad name or escaping
  directory refused before anything is held. One module rather than one dict
  per owner, because the three copies had drifted: the listing-template lock
  was not reentrant and was scoped to an instance the server had to pass to
  every operation, so a caller that forgot to pass it took no lock at all.
- **A write to existing workspace YAML edits it in place.** Listings, listing
  templates, mockup `template.yaml` and setup's `shop.yaml` are changed through
  `core/workspace/yaml_source.py` (directly or via `atomic.write_yaml_atomic`):
  only the changed values are spliced into the seller's text, so comments, key
  order, quotes and line endings elsewhere stay byte for byte, and a write that
  changes no value leaves the file unreplaced. Model-backed writers edit
  three-way, against the dump of the model the file held, so defaults and
  normalised values the seller never wrote stay out. Only a new file is
  rendered whole, in its owner's layout. Garment profiles and pricing plans are
  create-if-absent and never touch an existing file (ADR-0055), so a hand
  edit such as a trimmed colour list carries into every later listing. A
  profile records the catalog's brand and model verbatim, `®` included;
  matching normalises both sides, so a hand edit need not reproduce the
  symbol.
  The mechanism: ruamel's composer gives each node's exact span, the smallest
  node whose value changed is re-rendered with ruamel at that spot, and every
  other byte is copied through, because even a ruamel round-trip dump would
  normalise indentation, quoting and line endings the seller never touched.
  Values are compared with PyYAML's `safe_load`, the reader every owner uses,
  and ruamel is held to the same YAML 1.1 rules, so a rendered `'yes'` stays a
  string. The result is read back and must equal the intended document; when it
  cannot (an edit through an alias, say) the edit is refused and the owner
  writes nothing. Ordered rows with a declared identity, such as the named AI
  providers (ADR-0056), move with their source text when reordered, so a
  comment stays with its provider rather than its index.
- **A client is built through `core/connections.py`.** Which credential is
  resolved when, what a missing one means, and where the Etsy token file lives
  are one set of answers, not four (`cli`, `setup`, `auth` and the e2e layer
  each used to assemble the Etsy client themselves). The rule the module
  exists to hold: **a credential is resolved when it is used, never when a
  client is built**, so a workspace that has only ever rendered mockups can
  still `plan`. Etsy app keys, bearers and Printify tokens are lazy sources;
  the explicit `etsy_app_key` availability query is reserved for
  readiness/setup operations; setup's shop discovery uses that query to decide
  whether to look, then reads through the `etsy_shop_client` the CLI passes it,
  like every other caller. The server reaches these factories only through
  the `ClientFactories` `create_app` was given, which a real host fills with
  them.
- **A credential is found, verified and stored through
  `core/application/credentials.py`, and captured through `cli/credentials.py`.**
  Where it already lives (environment, then the workspace `.env`) and how to
  prove it are core's; what to say before asking, how to ask, and what to say
  when it fails are the CLI's. Capturing stays separate from storing because
  `auth` writes per credential as it goes while `setup` writes once every
  question is answered. `auth`'s credentials are independent, so a proved
  Printify token survives abandoning the Etsy sign-in; `setup` stores last
  because a token left by a cancelled run is a workspace that looks configured
  and is not. No operation combines proving with storing, and a token is
  verified from the value in hand, never from `.env`. Printify's proof is the
  shop list itself, which `setup` needs next. An Etsy consent near the end of
  its 90 days is only ever a warning: the credential still works, and
  refusing two weeks early would break commands over a failure that has not
  happened. OAuth consent and the loopback callback are a credential workflow,
  not the application server.
- **Secrets never enter the repo.** Tokens in `.auth/`, keys in `.env`, both
  gitignored, and both in the *workspace*, not the repo. `core/config/secrets.py`
  is the reader for environment/file API keys; `core/clients/etsy/tokens.py`
  owns OAuth token-file reads, writes and persist-before-use refresh
  (ADR-0027). A missing credential is reported by name and file, never as a
  raw `401` traceback.
- **A cancelled prompt raises; it is never a `None` a caller might miss.**
  `cli/prompts.py`'s `choose`/`text`/`confirm` answer `None` because that is
  the honest shape for a backend, but no wizard uses them directly — `pick`,
  `ask_choice`, `ask_text` and `ask_confirm` raise `prompts.Cancelled`, caught
  once in `cli/app.py`. A missed `None` here writes a `None` to a file.
- **Every price carries an explicit currency.** Bare numbers are rejected at
  validation. Retail uses the configured Etsy channel currency (NOK in the
  fixture/default setup); Printify manufacturing costs are USD. Apply does not
  convert retail prices, and the below-cost check requires comparable currencies
  (ADR-0019, ADR-0020). A bare number is a bug
  waiting to be a refund (ADR-0006).

## Editor saves

Every editor that autosaves a document writes through one module,
`src/ui/src/hooks/writeLoop.ts`. It owns the 800ms debounce from the last edit,
long enough that a run of keystrokes collapses into one request and short enough
that "Saved a moment ago" reads as true; a blur, a tab switch and an unmount cut it
short, so no save waits on the timer alone. It also owns one write at a time, collapsing edits into the next write, holding an edit until
it is written, and what a flush reports. A failed or refused edit stays held and
goes with the next edit or flush; it never retries on its own. The loop has no
React, no payload and no clock of its own: an owner gives it `send`, `merge` and
`failed`, and its rules are tested in the Vitest `node` project with an in-memory
transport and a manual clock.

Two owners sit on it. `ListingAutosave` (`hooks/listingAutosave.ts`, bound by
`useAutosave`) adds the listing editor's three states, unnamed, named but not on
disk and on disk, chosen when a write goes, so an edit made during a create or
rename is sent under the name it settled on. A value the server has already
written, such as an AI run's drafted brief, is adopted: shown without being sent
back, since sending it would write it twice and race the seller's next edit to
that field. A save sent before the adopt answers with the file as it was, so the
adopted values are laid over every response until a save sent after them answers,
and the seller's own unsent edits win over both. A listing template uses the same
class through its own `AutosaveTransport` (`listingTemplateDocument.ts`): a
valid-only `PUT` of the whole document, naming the draft as a create from its
source that carries the edits made before it, and the rename. It has no
`describe`, because an unnamed template's issues are its draft's until it is
named. A rename runs through the loop's
`afterWrite`: it waits for any write out, drains under the old name, and runs
only if that wrote, with no write going out during it. `useTemplateSession` keeps
one loop per opening of a template. Its edit carries only whether a save is owed
and whether it must go even with nothing changed, an approval; the draft is read
when the write goes. Payload shape stays with the owners, and so does the
preview hold, which answers the loop's `due` hook instead of flushing. A template
switch or reload makes the next read wait for the old opening's writes.

The template session's saves carry three further rules. Approving from the
Preview tab writes template.yaml even when nothing changed, because calibration
status is derived from that file: the write is the approval. A save refused
because template.yaml moved on (409 or 412) is a conflict, which only a reload
clears; retrying would send the same stale `If-Match`. A completed preparation
this session queued rewrites template.yaml's revision without changing what it
saved, so the session adopts that revision as its `If-Match` baseline, but only
while the disk holds exactly the saved document at exactly the prepared revision;
anyone else's completion, or an edit made since, still surfaces as a conflict.
Label-only saves move the revision without invalidating the preparation, so the
session lists those revisions and a preparation at one of them is up to date.
`pages/admin/useSaveQueue.ts` is a different model, acknowledging per key, and
does not use the loop.

A flush resolves once no write is out and answers `Settled`: `written`, meaning
the disk holds every edit made before the flush, or not, with a message in the
seller's terms. It never rejects, because the debounce, a blur and an unmount
have nowhere to send a rejection. Callers about to act on the file read the
answer. Deploy, Create listing template, Back to batch, Back to review and Clone stay on the page
when an edit was not written, since each goes on to read a file without it, and
the page head already says why. A template rename and a preparation refuse with
the message. Delete waits for the flush and goes on regardless: an edit that
would not save goes with the listing.

## Phone sheets and Back

On a phone, Back closes the open sheet the way it closes a native one, rather
than leaving the page under it. `src/ui/src/phone/sheetHistory.ts` does it, used
through `usePhoneModal`. Opening a sheet pushes one history entry: the same URL,
React Router's own state copied so the router reads it as the page it is on, and
a `phoneSheet` token carrying a per-page-load id, since a reload leaves an earlier
load's tokens in history. Back pops the entry; a capture listener on the window,
registered before the router's, sees the `popstate` first, keeps the router from
hearing it, and closes the sheet. The page never navigates.

A sheet closed any other way (Done, a swipe, an action) drops its entry with
`history.back()`, again unheard by the router. It waits a tick first, because an
action may navigate as it closes: React Router pushes the new page a microtask
later, and going back then would undo the navigation. When something else is on
top by then, the entry stays, an orphan: Back from the new page lands on it and
the router shows the old page, and the next Back skips the orphan's duplicate of
that page, so one Back still goes one page back. A page that replaces its own
address does it in `onPageEntry`, which waits for a closing sheet's entry to be
gone: the replacement would otherwise land on the sheet's. `test_phone_listings_browser.py`
covers Back on a sheet, on a sheet that hands over to a confirm, and after a
sheet closed by Cancel.

## Frontend build and asset distribution

`src/ui` is a self-contained npm project: React source and colocated Vitest
tests under `src/ui/src/`, its lockfile, design resources and Vite
configuration. `npm run build` writes `src/ui/dist/`, which is gitignored. The
Vite dev server proxies `/api` to a running `etsy-listings ui`. The typed
client is generated: `scripts/export_openapi.py` writes `docs/openapi.json`
from the FastAPI app and `npm run gen:api` turns it into
`src/ui/src/api/schema.ts`; neither is hand-edited (ADR-0011), and `poe check`
and CI fail when either differs from a fresh export. Only the modules
under `src/ui/src/api/` call the server: everything above them works in domain
types and never touches `fetch`, URLs or the generated schema.

`index.html` names the files every page loads, and the main pages are in them, so a
reload takes one round trip. The image editor with its canvas, a phone's layer
editing and the search box are in files of their own (`src/ui/src/lazyChunk.tsx`),
loaded once the first page that may need them is quiet; at a phone image's own address
the built page asks for the layer code beside the app's (`preloadLayers.ts`). The build
keeps only the icon weights the app draws (`iconWeights.ts`), and puts what every page loads in one
file, with one more for the part the buyer simulator's pages load too (`everyPageFiles.ts`).
`everyPageLoads.test.ts` builds the app and fails when a moved part is pulled back in, or when the
files grow in number.

`hatch_build.py` is a wheel-only hook configured in `pyproject.toml`. For a
release wheel it always runs `npm ci` and `npm run build` in `src/ui`, so an
existing `dist/` cannot hide stale source, and maps the result to
`etsy_listings/server/static` inside the wheel; `node_modules` never ships.
The sdist carries the npm source, lockfile and hook instead of built assets,
so a wheel built from it rebuilds the same SPA. `server/api/app.py` serves
`server/static` when present and otherwise the checkout's `src/ui/dist`, so
an installed wheel needs neither Node nor the checkout. Editable installs map
nothing: the hook reuses existing `dist/`, builds it when npm is available
and, when npm is absent, warns naming `src/ui` and lets Python-only
development proceed with `/api` working and no SPA. CI builds with `npm ci`
before editable `uv sync --frozen`.

### Simulator development server

On loopback in a source checkout, [the launcher](../src/etsy_listings/server/simulator_dev.py)
owns a private ephemeral uvicorn socket and a managed Node process. [Vite](../src/ui/scripts/simulator/frontend.mjs)
checks the private API's simulator flag and binds the requested public port.
It preserves the browser Host for API and upload requests so simulator links
return to Vite. Document requests use the same buyer paths as the API server.
Static, network and installed-wheel runs retain direct uvicorn serving.
See [setup](../README.md#editing-the-simulator-ui).

## Tests and enforcement

| Layer | Answers |
|---|---|
| Unit | Does this function obey its contract? (`Money`, slugs, hashing, path safety) |
| Golden | Did the pixels change, and which pass changed them? |
| Behaviour | Does an operation, plan/apply or a command do the right thing over time? (idempotency, re-render on change, refusals, coordination) |
| Contract | Core: does the vendor wire payload match, replayed through real httpx? Server: do HTTP requests, status codes, payloads and SSE events keep their shape? |
| Browser | Do the React app, the API and the renderer work together? |
| E2E | Does it work against the real Printify and Etsy? |

Python tests are grouped by the subject they exercise, then by layer:
`tests/core/{unit,behaviour,contract,golden}`, `tests/server/{unit,behaviour,contract}`
and `tests/cli/{unit,behaviour}`. Application operations are tested directly
under `tests/core/behaviour` without `TestClient` or `CliRunner`; server and
CLI tests keep adapter cases for parsing, mapping and wire or terminal shape.
Browser (`tests/browser`), real-service (`tests/e2e`), shared doubles and
builders (`tests/support`) and fixtures (`tests/fixtures`) stay shared.
Project-wide build and CI subjects — wheel packaging, CI selection, OpenAPI
export, import contracts and protected test imports — sit directly under
`tests/`. TypeScript tests stay beside their subjects in `src/ui/src/`.

Reach for a fake to test behaviour and a cassette to test payload shape. The
browser layer exists because nothing below it can catch a wiring mistake
between three otherwise-tested pieces.

Import Linter (`uv run lint-imports`, contracts in `pyproject.toml`) checks the
production graph transitively (ADR-0052):

| Contract | Rule |
|---|---|
| Core is transport-independent | `core` imports nothing from `server`, `cli`, FastAPI, Starlette, uvicorn, Typer or questionary |
| Server does not depend on the CLI | `server` imports nothing from `cli`, Typer or questionary |
| Only the launcher reaches the server | `cli` imports nothing from `server`, FastAPI, Starlette or uvicorn, except the single ignored edge `cli.ui -> server.hosting` |
| Deployment runs go through `Deployments` | `application.deploy.executor` and `.review` are importable only by `application.deploy.deployments` |
| AI runs go through `AiCoordinator` | `application.ai.runner` is importable only by `application.ai.coordinator` and `application.ai.batch_queue` |

The launcher exception is one import edge, not an exemption for the CLI
package. Tests are outside the linted graph, so
`tests/test_protected_test_imports.py` reads the same protected contracts and
lets only each protected module's own tests import it; shared support never
qualifies. `tests/test_import_contracts.py` runs the real contracts over an
isolated fixture tree to prove a representative direct and indirect violation
and a protected-module bypass each fail. `tests/core/unit/test_core_imports.py`
and `tests/cli/unit/test_cli_imports.py` prove in a fresh interpreter that
importing core loads no framework and registering CLI commands loads no
server. These checks constrain structure; behaviour, contract, golden and
browser tests remain the evidence of correctness.

`uv run poe check` fixes and formats, lints, typechecks, runs Import Linter and
runs Python coverage, then the equivalent frontend gates when npm is available.
Each check is a poethepoet task defined once in `pyproject.toml`, and CI calls
the check-only tasks, so local and hosted gates cannot drift. A per-edit hook,
`scripts/agent_lint.py`, gives coding agents the file-level subset of these
checks after every edit (static-analysis spec, S06).
Both coverage gates use an 85% floor with branch measurement. Browser tests
skip when prerequisites are missing unless `ETSY_LISTINGS_REQUIRE_EVERY_LAYER=1`;
E2E tests have credential guards and default pytest options exclude them.

CI runs a `quality` job (`poe lint`: format check, ruff, mypy, Import Linter,
once on Ubuntu), Python tests (Ubuntu and Windows) and frontend gates on PRs,
main pushes and manual runs, followed by a browser job on every trigger. The
Python job's `poe test-ci` explicitly uses `-m "not browser and not e2e"`: a
command-line marker replaces the default, so both exclusions must be stated.
Browser checks require Chromium and the built SPA and prohibit clean skips.

Some selections carry roles rather than layers. The five calibrator review
screenshots and the Marigold screenshot journey are artifacts, not oracles, so
they carry the `capture` marker and `tests/conftest.py` deselects them unless
`-m` names it: a screenshot whose only assertion is that a file exists cannot
fail for a product reason, and keeping it opt-in beat deleting it because
reviewers still want the frames. The Marigold journey's real checks (font
size, rail state, toolbar geometry) stay required in
`test_the_marigold_toolbar_fits_its_bar_at_desktop_widths`.
`tests/test_ci_selection.py` proves CI's browser selection equals `poe check`'s
and excludes exactly those six cases. Real process-tree timeout, cancellation and
UTF-8 cases live in their own behaviour subject,
`tests/core/behaviour/test_ai_process_tree.py`, apart from the fake-`Popen`
wiring units. The live Phase 3 publish cycle is one self-contained journey
(`test_the_full_cycle_from_nothing_to_a_media_complete_draft`) rather than
nine ordered cases, because the cases depended on each other's shop state and
could not be selected alone.

The speed check, `tests/browser/test_speed.py`, is left out the same way, behind the
`speed` marker. It times presses and reloads of the built app in headless Chromium, on a
local and a slow link, and holds them to limits. It needs a machine with nothing else
running and compares only with runs on that machine, so CI never runs it; what makes a
number true, a request not made or a file not loaded, is also held by an ordinary test.
`tests/support/page_timer.py` times from the press to the frame after the result is
painted. Some of Chromium's headless pages on Windows turn slow to draw, so `timed_runs` checks a
page's idle frames after each run and replaces a slow page with all its runs, whatever they took.

Vitest has three projects in `src/ui/vitest.config.ts`:

| Project | Environment | Contents | Run by |
|---|---|---|---|
| `node` | Node, no setup file | Pure rule modules with no DOM or browser API | `npm run test`, `npm run test:coverage` |
| `dom` | jsdom with the shared setup | Components, hooks and the HTTP/SSE adapters, which run against the browser `fetch`/`EventSource` they ship with | `npm run test`, `npm run test:coverage` |
| `design` | jsdom with the shared setup | The marver prototype frames under `src/ui/design/` | `npm run test`, `npm run test:design` |

A `node` subject that starts touching `document` fails with a
`ReferenceError`, which is the point: the split states each file's actual
dependency instead of giving everything jsdom. Prototype tests stay required
(`poe check` and CI run `test:design`) but sit outside production coverage, because a
prototype frame exercising production components is not production coverage.
Real-API E2E stays in its separate main/manual workflow.

The CLI exposes `auth`, `setup`, `new`, `plan`, `apply`, `unlock`, `ui`, `simulator`, `backup`,
`design` and `marigold`. A persisted run-history recorder and a general persisted
rate-budget module are absent.
Current transports already share retries, and Etsy has a per-transport,
header-driven `RateGate`; their existence does not imply those future modules.

## Native Marigold runtime

Core preparation's Runtime owns explicit setup, update and inspection under
ADR-0054. The app carries an independent worker distribution and complete
installation lock for Windows x64 with CUDA (production) and macOS arm64 with
MPS (testing). Verification compares the installed packages with the lock
entries whose markers match the worker's platform. Installation stages an immutable directory
beneath <home>/.etsy-listings/marigold/runtimes/<engine-version>/<installation-id>.
Only verified packages, checkpoint hashes and successful real normals, lighting
and depth smoke calls allow the global current pointer to change. Repair uses a
new installation ID. A job retains both its engine version and installation ID;
updates never overwrite the selected directory. Failed relocated installations
remain unreferenced for diagnosis and do not prevent an explicit retry.

Setup and update always perform deep validation: hashing every distribution file
and pinned weight, and asking the worker for its package inventory and GPU device. A pass
records each file's size and modification time, with the worker report, in the
installation's `verified.json`. Status compares against that record and answers
from it, across server restarts, while every file is unchanged; a changed, added
or missing file forces deep validation again. Same-size, same-time damage is only
caught by setup or update. A fresh worker handshake always checks the actual GPU
device and engine capability, even with a recorded report.

WarmWorker restarts a worker that exited idle, without retrying an active failed
call. It accepts one call at a time and refuses implicit queuing. The coordinator
owns remaining work and cancellation intent. JSON-lines v1 controls remain
readable during inference; cancellation retains the active call's validated
numeric artifact and starts no next call. The worker loads native pipeline
dependencies before starting its reader, since importing SciPy BLAS after that
thread started stalled the measured Windows process. Models stay in RAM under a
one-pipeline and 4 GiB tensor budget; on CUDA only active components enter GPU
memory, while on MPS the one retained pipeline lives on the GPU.
Diagnostics drain separately from protocol output.

The wire format is one pydantic module, the worker distribution's
`marigold_worker/protocol.py`. The worker validates every request line against
it and the application validates every reply line against it. The application
imports it from the embedded distribution, so both sides read one definition
and neither side keeps its own copy of the schema. It depends only on pydantic,
which the worker lock pins at the application's version. The models describe
the bytes 1.0.0 workers already emit, so editing them in place must never refuse
an installed worker. A change that worker would not understand needs a new
protocol and engine version, which forces `marigold update`.

Prediction files contain float32 arrays only. Readers check archive bounds,
headers, role/shape, finite values, ranges and checksums with pickle disabled.
Import contracts keep runtime installation and torch out of CPU rendering and
prediction loading. Preparation coordination, durable maps and rendering use
separate modules and never start inference implicitly.

## restic for workspace backup

The [workspace-backup spec](features/workspace-backup-20261123/spec.md) backs
the workspace up with restic, run as a subprocess (ADR-0060). Which restic runs
is `core/backup/binary.py`'s `ResticBinaries`: `ETSY_LISTINGS_RESTIC_BINARY`,
then the `backup.restic_binary` setting, then restic 0.19.1 pinned by the
SHA-256 of its Windows amd64, Linux amd64 and macOS release files. Only `backup init`
installs the pinned release. It downloads into a staging directory beside
`<home>/.etsy-listings/restic/0.19.1/`, checks the digest, unpacks and renames
the directory into place, and removes the staging directory on any failure
(`core/pinned_release.py`, which the upscaler's pinned binary shares). Import
Linter admits only `binary.py` to `installation.py`.

`core/backup/repository.py`'s `Repository` is the seam between the backup's
application modules and restic. Its operations are the backup's own: `init`,
`snapshots` (with or without a lock), `back_up` a folder with excludes
(reporting `BackupFigures`, returning a `BackupSummary` whose warnings name
unreadable files), `forget` by the retention, `prune`, `rewrite` every snapshot
without the paths some excludes match, `check` (a
`RepositoryCheck`), `restore` a snapshot into a target (reporting
`RestoreProgress`), and `verify_password`. Every operation that takes `cancel`
checks it before it starts. No application module knows a subcommand, flag,
exit code or `--json` shape. `core/application/backup_repository.py` opens
every repository, through `restic.py`'s `Restic` or an `OpenRepository` its
caller passes as `restic=`; behaviour tests pass `tests/support/restic.py`'s
in-memory repository.

Every backup operation (run, check, repair, restore, create, connect, set-up,
the status reads and each CLI command) works from a `ConfiguredBackup`, which
`configured_backup` in `core/application/backup_repository.py` resolves once
per operation from the `backup:` block (or one the caller already read), the
password and the located restic binary. Building it refuses a storage folder
that is not a full path and any storage folder or destination that overlaps
the workspace or another, so no operation can skip the separation check. The
value holds the workspace root, storage folder, destinations, password and
binary. It answers whether a folder may become a new storage folder
(`check_new_storage`) or a restore target (`check_restore_target`), and
whether a repository is present, and it opens the `Repository` (`open`) and
the state record (`state`). It runs no operation itself. One rule decides
"inside" for every check: `inside` resolves both paths and asks `pathlib`,
which on Windows ignores case. The coordinator asks `has_repository` of the
settings alone before it builds the value, because a workspace restored from
another machine can name a storage folder this one refuses, and that case
must still read as a missing repository.

`core/backup/restic.py`'s `Restic` is the real adapter. It runs each
operation as one command with `--json` through
`subprocess.Popen` with line-buffered stdout, reading each line as
restic writes it. It does not use `core/ai/process.py`'s `run_managed`, which
takes no environment and buffers output. The password reaches restic only as
`RESTIC_PASSWORD` in the child's environment. Inherited
`RESTIC_PASSWORD_FILE`, `RESTIC_PASSWORD_COMMAND` and `RESTIC_REPOSITORY*`
are dropped, and any echo of the password in an error is redacted. Exit codes
10, 11 and 12 become `RepositoryNotFoundError`, `RepositoryLockedError` and
`WrongPasswordError`, carrying the message of restic's `exit_error` line.
Cancel, or abandoning the stream, interrupts restic's process group so it can
drop its lock, then kills the group after five seconds.

The password is `ETSY_LISTINGS_BACKUP_PASSWORD` in the workspace `.env`.
`scaffold.write_env_value` replaces `.env` atomically and durably, because the
file holds this machine's only copy of the password.
`core/application/backup_repository.py` stores a new password before
`restic init` runs, so no repository can exist whose password was never
recorded.

`core/application/backup_run.py`'s `BackupRunner.run` is one backup. Given the
server's `JobGate`, it pauses, waits for work in flight, snapshots `.state/state.db` to
`.state/state.snapshot.db` via `sqlite3.backup()`, runs `restic backup` (excluding live
`.state/state.db*` and `.cache/cache.db*`), and resumes jobs as soon as `restic backup` ends,
whether it succeeded or not. `forget` and the weekly `prune` and `check` run after the resume.
`PreparedRestore.run()` and `state_db()` both promote `.state/state.snapshot.db` back to
`.state/state.db` after a restore (ADR-0078). A restore holding the
repository skips maintenance. The CLI's `backup run`
passes no gate. A failed or interrupted check blocks copying and repair until
the repository passes a check. `EXCLUDES` leaves out live SQLite files and the temporary names the
app's own writers use, and `tests/core/behaviour/test_backup_excludes.py` fails when a
writer renames its temporaries. A backup that skipped unreadable files (restic's
exit code 3) still counts, with those files as warnings. `core/backup/state.py` keeps the last prune and check in
`~/.etsy-listings/backup-state.json`, with each destination's last copy, last
check and the changed and unexpected files found there. The state names its
repository, so pointing the app at another one starts afresh instead of
reusing a prune time that belongs elsewhere. Every run, including a failed
one, is appended to `backup-history.jsonl` as one JSON line: a run only ever
adds an entry, so an append rewrites nothing, and a line a crash cut short
loses only itself. The last successful backup is read from `restic snapshots`.

After a successful run, `BackupRunner` copies the repository to each
destination with `core/backup/destinations.py`, which is plain file operations
and no restic. It lists both folders in restic's read order and abandons a
source listing if the snapshot or index directories changed while it read
them. It refuses a destination holding a changed file, copies what is missing
in write order through hashed `.copying-` temporaries, and then deletes expired
files in reverse order. Before deleting an expired file it checks that the
destination config and the file still match the listing and that the file
matches its hash. Publication uses a no-overwrite rename on Windows and a hard
link elsewhere. A filesystem that rejects hard links stops the copy. Once 30 days have
passed, a run hashes a 5% sample of the destination. The state file keeps each
destination's last copy and check and the changed and unexpected files found
there. A change the sample found keeps its size, so the state passes it to
later copies until `BackupRunner.repair` moves it to
`<destination>-set-aside-<date>`.

In the server, `core/application/backup_coordinator.py`'s `BackupCoordinator`
owns backups. `create_app` builds it with the `JobGate`. The lifespan starts it
after the other coordinators and stops it right after the gate, which stops
restic part way and records the run as stopped. It runs one backup operation
at a time, a run or a repair, so a repair never meets a run's copy at a
destination. A second operation is refused with a 409 (`ConflictError`). A
backup is due `interval_hours` after the newest snapshot restic lists, or at
once when there is none. A failed run is tried again an hour later, not at
every check. The scheduler checks at start-up and then every five minutes. Each
check reads `settings.yaml` again, and a Setup save wakes it. A repository
folder without restic's `config` stops the schedule. The clock, `home` and the
restic launcher come in through `BackupEnvironment`, so tests never sleep for an
interval or touch the real home directory.

`core/application/backup_overview.py` works out the status on every read from
the state file, the history and the snapshots. That covers the last success,
when the next backup is due, the running step with its job and file counts, the
repository and each destination, and every warning in the spec's *Status and
warnings*. Nothing is stored, so a warning clears as soon as its problem does.
`server/api/backup.py` serves it as `GET /api/backup`, the one status source
for the Backup page, the banner and the nav icons. The router also has
`GET /api/backup/history`, with each run's retention bucket, and `POST` for
`run`, `setup` and `repair`. Setup's edits save through
`PATCH /api/admin/settings` as `backup_destinations`, `backup_interval_hours`
and `backup_retention` (written to `backup.destinations`, `backup.interval_hours` and
`backup.retention`). The destinations are known by their path (`ITSELF` in
`yaml_source`), so a comment stays with its path. A destination folder is
created only by set-up or by the save that adds it, and only inside a folder
that exists (`core/application/settings_save.py`).

The server also owns the backup's naming conventions, and its responses carry
what they derive, so the browser never re-implements them. Each destination in
the overview has its display `name` ("iCloud Drive" for an iCloud folder, else
the folder's own name), `icloud`, a `short_problem` for its pill, and, while it
has changed or unexpected files, `set_aside`: the folder Repair would use
today, from `destinations.planned_set_aside`, the same name sequence
(`-2`, `-3`...) the repair takes. History entries carry each copy's
destination `names`, each snapshot its default `restore_target`
(`backup_restore.default_target`), and the overview the
`password_min_length` the set-up and Create forms pre-check. Set-up, Create,
Connect, settings and shop saves refuse with a `kind` that alone says what to do:
`stale` (412) means reload, `conflict` (409) and `invalid` (422) carry the
reason and field errors.

In the UI, the shell's `BackupStatusProvider` polls `GET /api/backup` once for
every surface. `useBackupStatus()` returns no raw status. It returns a
`BackupView` from `ui/src/shell/backupAttention.ts`, a pure module that encodes
the interactions doc's *Warnings* table in one place. The view says whether
backups are loading, unread, off or on. It gives the warning the shell banner
and both nav marks show, and each banner on Status and history with its action:
connect, repair, or one Try again for the rest. It also says whether a backup
or repair is running and whether a restore is running, and gives each
destination's files to check. A destination has changed files only when a
`changed` warning names it. The shell, the Admin nav, `BackupSection`,
`BackupPanels`, `backupText.summary` and `useRestore` only draw the view.
The adapters in `ui/src/api/backup.ts`, `workspaceSettings.ts` and `shop.ts`
answer success or one `Refusal` from `ui/src/api/refusal.ts`: `stale`, or
`refused` with its message, field errors and an optional `connectFrom`. The
save queue and `BackupSection` word a refusal from that alone. The browser keeps
only two instant pre-checks, both refused by the server too: the password
length and a target that looks like the live workspace.

A restore is `core/application/backup_restore.py`, the whole sequence for the
server and the CLI alike. `prepare_restore` resolves the configured backup once,
checks the target with `ConfiguredBackup.check_restore_target` (which refuses the
live workspace, the repository, the destinations, paths inside any of them and a
folder that holds files), opens the repository and finds the snapshot, all before
restic writes. The `PreparedRestore` it returns runs the restore: just before
`Repository.restore` starts it checks the target again, against `settings.yaml`
read afresh, so a folder saved as a destination or storage folder since, or files
that landed in the target, stop it. `Repository.restore` restores a one-folder
snapshot's contents (`restic restore <id>:<folder> --overwrite never`), so the
target holds the workspace itself and nothing that reached it is overwritten.
The server runs a prepared restore as a job on `BackupCoordinator`, which owns
only the thread, the status, the maintenance reservation and shutdown: one
restore at a time, beside the backup slot rather than in it. Restore takes
restic's shared lock, so scheduled backups keep running. A backup during a
restore leaves `forget`, `prune` and `check`, which need the exclusive lock, to
the next run. A restore requested during maintenance waits for those commands
to finish. `POST /api/backup/restore` starts it, `POST /api/backup/restore/stop` stops it
and leaves the files restored so far, and `GET /api/backup` carries its
progress as `restore`. `GET /api/backup/snapshots` lists restic's own
snapshots for the restore dialog, including ones made by hand. The CLI's
`backup restore` prepares and runs the same restore in the foreground and only
prints.

Every way a backup storage folder gets its repository goes through
`core/application/backup_provisioning.py`: Setup, the missing banner's Create
and Connect, and `backup init`. Each caller says only where the repository
comes from (`NewRepository`, or a `DestinationCopy`) and how the password is
got (`PasswordSource.typed` for Setup's form, `PasswordSource.stored_or` for
the rest). `provision` refuses everything it can first, writing nothing: a
storage folder that overlaps, already holds files or has no parent folder, a
new repository while a destination holds a repository's copy
(`holds_repository`, with `connect_from` in the refusal), a copy that is not
a repository, and the `backup:` save itself (`settings_save.check_settings_save`:
revision, destinations and validation). Only then is the password asked for. It then stores the
password, builds the repository in a `<folder>.provisioning-<hex>` staging
folder beside the target (`restic init`, or the destinations' own one-way copy
that the password must open and that must pass a `check`), renames it into
place, chooses the workspace ID (ADR-0061) and saves the block last. A failure
at any step undoes the ones before it, so the workspace is left as it was: no
password, no block, no repository and no staging folder; an undo that fails is
logged rather than raised over the failure it undoes.

The order is what makes that hold. Refusing first means a stale page or an
invalid interval is refused before a copy that can take many minutes, and a
terminal never prompts for a password an attempt would refuse anyway. The
password is stored before any repository exists, so even a process killed part
way never leaves a repository on this disk whose password this machine did not
record; killed there, it leaves at most the password, which is only a retry,
and a failure the process sees puts `.env` back byte for byte. The repository
is built in staging and renamed whole, so the storage folder is never half a
repository, and the undo removes only a folder holding restic's `config`,
remaking the empty folder the seller named. The block is saved last as the
commit point: once it names the folder the schedule may back up into it, so
the folder must already hold a complete, checked repository; the save checks
the revision again. A new repository is refused beside a destination's copy
because the copy would then look changed. When connecting, a wrong password
stops at the first copy, since every copy has the same keys, and a wrong
password read from `.env` says how to change it there, because it is never
asked for again.

A missing repository has two ways back, in `core/application/backup_missing.py`,
both refused while the configured folder holds restic's `config`.
`POST /api/backup/repository` creates one in a new or empty folder and starts
the first backup. `POST /api/backup/connect` copies an existing one, usually a
destination. Connect holds the backup slot while it copies. The status's
`repository.password_stored` tells the page whether to ask for a password.
`repair_destination` refuses a destination whose `config` differs or is
missing while restic files remain (a `ConflictError`). The ordinary copy also
stops in these cases.

First-time set-up connects too. `backup_setup.prepare_set_up` refuses what
only set-up refuses, and asks `backup_provisioning.source_for` whether the
destinations hold a repository: copies of one repository share `config`'s
bytes, and only a copy holding every file the others hold may be the source.
A copy whose files are all in another (one still syncing) is left out, so the
first copy back only adds to it; a source missing files the other has would
have them deleted as expired. Part of a copy without `config`, two different
repositories, and copies that each lack files the other has are refused.
When one does, `POST /api/backup/setup` and `backup init` connect it (the
first copy that opens and passes a check) instead of creating, and the
coordinator holds the `connect` slot meanwhile. The answer's `connected` names
the destination and the snapshot count.

## Node layer renderer

The [layer editor](features/layer-editor-20261213/technical-design.md) draws an image's layers in
Node with the same shared core the browser uses (*The Node renderer*). Three pieces:

- `src/ui/renderer/`: its own `package.json` and lockfile (Konva, @napi-rs/canvas), `protocol.ts`
  and two entries. `main.ts` reads JSON lines on stdin and answers each on stdout: `render` (writes
  raw RGBA to `out`, answers the core's issues and, on request, the Konva tree), `issues` (no
  drawing) and `version` (the bundle's SHA-256, Konva's and the canvas's versions). It draws with
  `konva/napi-backend`, which matched Chrome on every spike scene. `parity.ts` is the same
  protocol on Konva's browser build, for the parity test only. `npm run build` writes both to
  `src/ui/dist-renderer/`; the wheel carries `render.mjs` and the package files in
  `core/layers/renderer/`.
- `core/layers/runtime.py`'s `LayerRuntime` installs Node 24.24.0, pinned by the SHA-256 of each
  OS's archive, into `<home>/.etsy-listings/node/<version>/` through `core/pinned_release.py`. It runs
  that Node's `npm ci --omit=dev` of the renderer lockfile into
  `<home>/.etsy-listings/layer-renderer/<lockfile hash>/` and copies the bundle beside it as
  `render-<bundle hash>.mjs`, so Node resolves the packages from the bundle's folder and a new bundle
  needs no reinstall. `etsy-listings setup` installs both; `ensure()` installs lazily. A failure
  names `etsy-listings setup`.
- `core/layers/renderer.py`'s `LayerRenderer` keeps one warm worker per render run, started on
  first use. Pillow encodes the PNG from the raw pixels (napi-rs's own PNG encoding was ~870 ms
  of a ~900 ms render). A refused request leaves the worker up. A crash or a timeout stops it with a
  `LayerRenderError`, and the next call starts a new one.

`core/layers/files.py`'s `LayerFiles` is the one reader and writer of layer files. A save takes the
listings' locks, checks every version before writing, and keeps each entry's `layers:` in step with its
file; deleting a graphic component is one such save of every file that uses it, then the component's
deletion, with the component's lock taken after the listings'. It also answers which images use a
component or a picture. A file no entry names never counts there, and one that can't be read counts as
possibly using what its text names
([*Layer files*](features/layer-editor-20261213/technical-design.md)).

`core/layers/images.py` is the one way from a listing to its drawn layers. `LayeredImages` opens a
listing once: it reads `listing.yaml`, each layer file and each graphic component at most once.
`image(entry_id)` answers `NoLayers`, `BrokenLayers` with the messages that say why, or
`DrawableLayers`. They are three types so that a broken image can't be taken for one without layers.
`DrawableLayers.drawn()` is the only description of what the layers add to a scene: the render
stage's hash for the layered image and the preview's ETag are both made from it. `draw(base, target)` is the only
drawing recipe. Validation and deploy ask `problems()`, the render stage and `scene-preview?layers=1`
ask `image()`, and only `DrawableLayers` can draw.

`application/layer_previews.py` names a layered preview before drawing it: its identity is a digest
of the scene's own identity and `drawn()`. Both sizes' ETags are made from that identity, so a
browser holding the picture gets a 304 and Node isn't started. The full-size picture is kept under
the identity in the scene cache (*Durable Marigold maps and CPU composition*), and the editor size is
shrunk from it. Another screen, a reload or a restarted server therefore reads what was drawn the
first time. `drawn()` is taken again after drawing: if a picture or font was replaced meanwhile, the
drawing is refused, not kept.

`GET /api/listings/{name}` answers `picture_versions`: for each gallery mockup, a token for its bare
`scene` and one for its `layered` picture, null without layers (`application/picture_versions.py`).
The scene's is made from the `file_version` stamps of the template, its current map, its photo and
the files it prints, with the listing's own positions; the layered one adds `drawn()`. Nothing is
decoded or drawn for them. A token may change when the pixels don't, as when a file is written again
with the same bytes; the ETag then still answers 304.

`galleryPicture` in `src/ui/src/media.ts` is the one address of a saved gallery entry's picture. It
puts the entry's token in `v`. The tokens arrive with the saved gallery they describe, so a page
can't ask for a picture before the save it shows has landed. The Images tab, the image editor's
strip, the phone's image page, listing cards' slideshows and batch covers show layers; cards and
covers load lazily and fall back to the plain mockup when the layers can't be drawn. The image
editor's background is bare, since the canvas draws the layers, and so are an order's pictures.

`core/layers/pictures.py`'s `picture_file` is the one lookup from a layer's picture value to its file.
`LayeredImages` hands the renderer its path and `GET /api/layer-picture` serves the same file to the
editor, whose address is made from the value and the listing's name. The value comes from a URL, so
the lookup is a path-safety boundary: it answers only a bundled sticker, or a picture file whose
resolved path is inside the workspace and in no hidden folder.

Tests marked `layers_node` run the real renderer installed under
`ETSY_LISTINGS_LAYER_RENDERER_HOME` (`scripts/install_layer_renderer.py <home>`, which CI runs on
every python leg and the browser job, cached on Node's version and the lockfile). Locally they skip
when it is unset. The parity test (browser layer) holds the browser and Node to identical Konva trees
and edge-only pixel differences. Its Chromium runs with `--font-render-hinting=none`: Linux
Chromium otherwise hints fonts, rounding glyph advances that napi-skia and Chrome on Windows and macOS
leave fractional, so a browser on a Linux desktop can place letter-spaced and curved text a pixel
or two away from the deploy render. Chrome on macOS strokes outlined text thinner than napi-skia, so
there the parity test expects its outlined scene to differ. The goldens in `tests/core/golden/layers/`
pin the Node output on Windows and ubuntu, and match on an Apple silicon Mac. Everything else uses `tests/support/fake_layer_worker.py`, which replays recorded
answers.

## Image editor tools and assets

The shared editor chrome preserves the prototype's neutral canvas, white islands, Inter
typography and blue active states (user amendment, 2026-12-14; layer-editor plan P5).
Appearance is scoped to the editor root and its popovers, supporting both image and
component editors without changing the app theme. The Organic shell and title/Sample bar
retain their own typography and palette. Loading the chrome's Inter face does not change
artwork font choices or renderer inputs.

The image editor's `LayerEditor` owns selection, active tool, inline text target and document
history. Libraries create layers through the shared core's constructors; the canvas writes
positions, transforms and completed text edits back through the same editor. Which handles a
selection gets, what a gesture changes and where a new layer lands are decided in
`layers/editor/gestures.ts`, which has no Konva, so Vitest's `node` project covers them. Snapping uses
screen-pixel tolerance against image edges and centres and other layer centres. Component
library previews use the same description and `SpecNode` as the canvas.

Reference inputs use the core's catalogue, parser, scope checks and evaluator. Text combines literal
parts and labelled chips; typed controls replace a literal with one fitting reference. The same
issues colour the chips, explain the affected controls and mark their layer rows. Listing validation
continues to own gallery badges, listing issues and deployment refusal.

What the document is saved to sits behind one seam, `SavedDocument`
(`layers/editor/savedDocument.ts`), with two adapters: `ImageDocument` (an image's layer file, the
listing's fields and the other layer files a field rename touches) and `ComponentDocument` (a graphic
component and the values its copies on images hold). An adapter owns its versions, the order of its
writes and what a failed save left undone; `LayerEditor` only decides when to save and what the
seller chose in a conflict. `save` replaces nothing that changed since it was read. `rebase` (Keep
mine) accepts those changes, so the next save replaces them, and `reload` (Use theirs) answers
the document as it is on disk.

The editor's document history includes listing fields and the other image files a field rename
touches. A rename reads those files, rewrites them through `ops.renameField`, saves against each
file's version, then patches `fields` through the listing route. These are sequential writes, not a
multi-file transaction: a stale refusal holds the local document for Keep mine or Use theirs.
Rename starts from freshly read fields so unrelated external field edits survive. Keep mine
reloads file versions and finishes the pending document; already saved matching files are skipped.
Use theirs reloads the actual persisted files, fields and listing issues, keeping any earlier writes
visible even when they leave references missing. It does not roll those writes back.
Removing a used field leaves its references to surface a missing-value issue. Context refreshes keep
the previous answer visible until the next arrives, preserving selection and history across saves.

The component editor is the same `LayerEditor` with a component as its document
(`pages/components/`). A variable's identity can change under images that use it, so each save
writes the component, then brings every image's copies along: `ComponentDocument` compares the
variables last followed with those just saved and rewrites each using image from a fresh read through
`ops.followVariables`, retrying a file that changed in between. The component is written first so a
refused save touches no image. Copies' values are never in the component's undo history; undo
follows the variables back the same way. Variable identities don't survive a reload, so Keep mine
compares the variables last read with those on disk: exactly one gone and one new of the same type is
a rename, and the copies' values come back under the seller's name. Anything else is a guess, so
values held under names given elsewhere stay as they are. A copy that can't be written leaves the
save failed, and Retry goes on from that image. Deleting sends every using image's detached layers with
the delete, and the server refuses the whole request if any of them changed.
The Preview on choice supplies only the context references resolve against.

A phone has no canvas. `useImageEditorRoute` opens `ImageValuesSheet` there instead: the same
`LayerEditor` (`useImageEditor`) and value controls, for the copies' variables and the listing
fields the image uses (`fieldsUsed`), plus a custom listing's Sample. The `Pictures` context's
`readOnlyReferences` makes values that hold references read-only.

No edit is lost without the seller being told. `LayerEditor.leave` saves and answers whether the
editor may go: edits that can't be saved hold it once, and asking again about the same edits
discards them. `useLeaving` puts every address change out of an editor through it with the router's
blocker, so it covers Close, the strip, Back and links alike, and asks before the page unloads. The
phone's sheet, whose closing changes no address, also calls `leave` itself and reopens when held.

Each image opens its own `LayerEditor`; the dialog keeps every image's history and the clipboard
between them (`KeptEdits`). A kept history is used again only if the image's layer file still has the
version it was left at. Steps up to the last field rename are dropped, since a rename also rewrote
the other images' files.

A gallery change carries the `media_version` it was made against, and the server refuses a stale one
(412) without writing any of it. `ListingAutosave` then holds the gallery back, keeps saving
everything else, and offers the saved images.

A preview whose layers can't be drawn is refused (422), never answered with the bare scene under the
layered picture's address or ETag. The page then shows the plain scene from its own address and says
the layers failed.

Font and image pickers and the + Add menus use the app's modal focus stack within the wide dialog. Their flyouts
are fixed to the window and dismiss on surrounding scroll or resize. Font previews and the
canvas share pending font loads and registration, with per-consumer redraws; failed loads
retry on a later consumer. Image choices combine the layer context's pictures, common media, the
seller's own stickers (`stickers/`, where an uploaded SVG is saved as the PNG the browser drew) and the
bundled sticker catalogue. Uploads surface the server's collision suggestion and affected
listings/components before replacement. Successful uploads advance a browser-only asset
version so unchanged references reload their pixels in the picker and canvas;
the version never changes the layer document or its save precondition. The listing page also reads
the listing again after an upload, or when a sample's proofs were made again, for the new
`picture_versions`.

## Durable Marigold maps and CPU composition

`preparation.numerics` ports crop planning, mask proposal, robust normals/depth
fitting and baking from the evaluated prototype. It accepts explicit evidence
arrays and edited visibility, with cancellation checkpoints between CPU phases.
`render.material` samples normalized material coordinates in premultiplied linear
colour and composes ordered layers. Both lighting alternatives remain in maps;
appearance controls require no fitting. Photo warp goldens retain their bytes.

Schema 2 stores placement maps over bounded half-open photo extents, with a
sixteen-pixel halo for photographic blur and material derivatives. Array origins
retain global photo pixel centres; the renderer returns the complete original-size
photo. Extents enter schema 2 numerical identity. Schema 1 full-photo assets keep
their original validation and digest rules without inference or migration.
ADR-0054 records the measured storage cost behind this amendment.

The editor replays draft masks at the acknowledged calibration revision and fits
retained validated evidence into a transient 17 by 17 mesh and 1024px composite.
Interactive artwork is capped at 3072px. These frames carry no accepted render
identity and publish no assets. Autosave keeps its 800ms minimum idle deadline
and waits for the current interactive request to settle, then independently
reconciles durable 49 by 49 maps. Full-quality Preview and export retain original
artwork and photo size. Revision fences reject superseded requests without
implicit inference. The read-only evidence reader is separate from job-owned
prediction publication and retention. Automatic selected-template status reads
wait for the pending preview loop to settle, then fetch fresh readiness and
reattach to active work. Explicit status and cancellation APIs remain available.
CPU preparation yields at numerical phase checkpoints and between the existing
conjugate-gradient solves while an interactive request is active in the same
workspace. Waiting holds no template or coordinator locks and still observes
cancellation and close intent. Per-solve cooperation does not write journal
records or change solver arithmetic. Each phase retains full revision checks.
A single active solve is not preempted; inference dispatch remains independent.
Validated decoded evidence shares a fixed 384 MiB cache budget, with file-version
checks retained before reuse. Validated generation maps share 512 MiB
(`MAP_CACHE_BYTES`), editor composite maps 64 MiB, and generation validation
proofs 128 entries. Each is a `core/bounded_cache.BoundedCache`, so every one
evicts least-recently-used first and serves, without keeping, a set larger
than its whole budget.

`preparation.artifacts.Artifacts` owns validated generation publication, readiness,
acquisition and reference-aware cleanup. Workspace derives every durable path and
owns enumeration/removal. Publication and reader leases use the canonical
mockup-template lock domain. Active publishers register before exposing staging;
readers retain one complete generation while replacement and cleanup proceed.
Saved readiness reconstructs current inputs with accepted evidence identity from
the durable manifest, without prediction cache or installed model dependencies.

The [schema 1 and 2 contract](features/marigold-20261001/artifact-contract.md) records
coordinate conventions, array bounds, allocation limits and coordinator-facing
contracts. Numeric content identity excludes storage and provenance. ZIP and NPY
checks happen before array allocation, and CPU import contracts exclude inference
installation and torch. Shared colour dimension checks are mechanical validation;
full photo quality is reviewed separately in the
[integrated native validation](features/marigold-20261001/quality-validation.md).
The measured fence colour variants are unsuitable for shared reference maps;
separate independently prepared templates are the agreed remedy.

## Durable preparation jobs

`application.preparation.coordinator.Preparations` owns explicit preparation and
CPU-only Save reconciliation under ADR-0054. Synchronous host calls run off the
HTTP event loop. Deep runtime and artifact checks hold no workspace journal lock,
so another template's status and cancellation remain available. The host supplies
runtime/worker and executor boundaries; the default owns one GPU executor, one
CPU executor and one warm worker selected by immutable engine/installation IDs.
CPU fitting may overlap the next template's serial GPU calls.

Atomic job records own saved photo/mask snapshots, request receipts, submission
order, cancel intent, validated prediction references, CPU archives and events.
Only a protocol dispatch guard decides whether an unstarted model call may run.
Cancel records intent before acknowledgement; the active call finishes and keeps
valid evidence. Safe checkpoints reread calibration and cancellation. Geometry,
masks, main photo and inference settings can supersede work; appearance and
placement order do not. A superseded request never authorizes new inference.

Recovery recognizes exact planned automatic-mask bytes after interrupted mask
commits and a published matching generation before its completed job record.
The complete placement set is mandatory. Save reconciliation queues CPU work only
when existing validated evidence covers every clipped 40-percent crop. Startup
also reconciles saved templates, closing the calibration-commit/job-create gap.
Changed-photo masks remain a refusal until explicitly reset for that photo.

Prediction sets register publication ownership before exposing staging and switch
their pointer only after complete validation. Current sets, active publishers,
active jobs and reusable failed/cancelled attempts protect cache files. A later
complete replacement retires historical attempt references before deletion. Map
cleanup also respects artifact reader leases. Durable masks and map generations
survive cache removal. Step journals retain at most 512 events with monotonically
increasing sequence IDs; a cursor older than retained history requires status
resynchronization. Receipt-only changes do not emit another step event.

## Prepared listing rendering

`preparation.readiness.template_readiness` answers whether any saved template
can render, for calibration status, `WorkspaceFacts`, the render stage and the
template catalogue. Callers do not check the renderer first: Photo warp is
`not_required` without reading maps. Each cause is a typed reason carried by the
`ArtifactError` subclass raised, never parsed from a message. Listing checks
block referenced templates with unavailable maps. Reusable listing-template saves
remain structural; their materialized listings must pass deployment readiness.

Under ADR-0054, the render stage resolves artwork through `DesignPlacement` for
each placement and hashes accepted numerical map content, ordered artwork pixel
identities, target photo pixels and appearance. Its Marigold scene identity is
shared with authoring previews. YAML formatting, inactive settings, generation
names and inference provenance do not enter that identity. Photo warp keeps its
existing byte hashes and composition pipeline.

Each planned scene carries its renderer as one tagged value: `PhotoWarpRender`
holds the per-layer frozen `RenderConfig`s, and `PreparedRender` holds the
leased preparation inputs, appearance, scene identity and map content. The
recipe, scene hash and drawing each match on it once. Neither shape has
optional fields that only matter for the other renderer, so a scene cannot
half-describe both renderers. A prepared scene takes only placement geometry
from the template, for its swatches, and never builds a Photo warp configuration.

Plan, apply and every preview compose through `preparation.scenes.lease_scene`,
which reads saved inputs, acquires one immutable generation for the target photo
and names the scene identity in one place. `application.scene_previews.saved_scene`
picks the renderer for the listing and listing-template previews, so no route
does. Before composing
or promoting a deployment preview, apply rechecks saved preparation inputs and
actual scene identity. Matching previews copy their exact PNG bytes; changed
artwork, photos or maps cannot authorize stale promotion. Output file hashes
remain the separate upload axis. Cache removal recreates rendered images from
durable assets without model installation or inference.

A layer the listing positions on a Marigold template (ADR-0058, option B) is
drawn by `lease_scene` with a position fit from `preparation.position_fits`:
maps fitted directly to the posed quad from the template's retained evidence
(`preparation.evidence_reader`), stored content-addressed under
`.cache/position-fits/<key>/` and validated on load. The key digests template,
placement, posed quad, mask, evidence identity, photo and inference settings, so
listings with the same position share a fit. A per-fit lock makes plan and
previews wait for a fit another caller is running. The scene's map identity
combines the generation digest with each fit's digest, so only positioned
scenes' lockfile entries change. Evidence that misses a posed quad refuses;
`Preparations.cover` queues a *coverage* job that infers only the padded quad's
crop, retains it after the template's own evidence and publishes no maps.
`application.position_coverage` decides when: saving a position, saving limits
that widen an axis (for every template a listing positions; the Settings
impact read names the same templates), and a calibration save of a positioned
template. Narrowing queues nothing. `application.position_fit_pruning` removes
fits that no position in use produces against the template's current evidence: a
listing's, its proof mockup's, or the own mockup of an order that hasn't shipped or
been cancelled. The scene warmer runs it at startup and whenever its queue drains,
sparing fits being written, leased by `lease_scene`, or stored after the scan
began.

Every full-size scene of either renderer, previewed or applied, is kept in
`preparation.scene_cache.SceneCache` (`.cache/scenes/`), named by its pixel
identity (`prepared_scene_identity`, or `photo_warp_scene_identity`: photo
pixels plus each layer's render config and artwork pixels) and evicted least
recently read first past 3 GiB, which holds a full batch. Layered previews share the folder and the
budget, each under its own identity. It is separate from the per-listing
`.cache/previews/`, which deploy review keeps and prunes. Every entry is
written under an identity computed from the very arrays composed, so apply and
previews share entries without trusting anything but that identity. A preview
reaches the identity without decoding through `PIXEL_DIGESTS`, which keeps each
photo's and design's pixel digest only while its `file_version` stamp is
unchanged; preview responses carry the identity as their ETag. Those digests
are also kept on disk (`RememberedDigests`, `.cache/pixel-digests/`, one JSON
file per file and kind, with its stamp) so the first view after a restart need
not decode. Only the Listing Images preview reads them (`remembered_scene`,
for `GET /api/listings/{name}/scene-preview` at full size), and the editor
then calls `.../scene-preview/check`, which computes the digests, corrects the
kept ones, and says whether the picture changed so the editor fetches it
again. `saved_scene`, the scene warmer, render and deploy never read them.
On Windows,
USNs are trusted only while a short read-data metadata handle excludes other
writers. An open writer can coalesce USN reasons, so a sharing conflict uses
the existing content-hash fallback. Atomic replacement remains shared.
This guard can temporarily reject another program opening the same file for
an in-place write. The handle is held only for the metadata query and is
closed in `finally`. Retain this trade-off rather than hash every Windows
cache check: repeated whole-file reads scale with source and prediction-file
sizes and would add work even when their contents have not changed. The
fallback still hashes when a writer is already open or a USN is unavailable.
One composition
runs per identity: a second request waits and reads the first one's entry. At
most four Marigold compositions run at once, across previews and apply.

The `ui` server fills the cache ahead of the Listing Images tab:
`application.scene_warming.SceneWarmer` takes every listing an accepted create
or PATCH leaves saved, and composes each template entry in its `media:` through
`saved_scene` at full size, the scene-preview endpoint's own path, so it stores
under the identity the endpoint looks up. One worker thread composes one scene
at a time, so warming holds at most one of the four Marigold slots and the
seller's own previews keep the rest; a listing saved again mid-pass stops after the scene in hand and
requeues, so the next pass reads the listing as saved. A scene the endpoint
would refuse is skipped. Warming is a head start, not a record: shutdown
abandons the queue, and the CLI never warms.

The same worker draws custom orders' mockups ahead of the order page.
`OrderStore.update_custom` tells it (`orders.mockup_watch`) once a version is stored
or the order's mockup changes, whoever saved it: a design run, the simulator's
stand-in or the seller. That requests the order, which goes before any listing in
the queue and composes every version on `proof_mockup` in `colour_slug`. It asks
`serve_saved_scene` for what the page asks `GET /api/mockup-preview` for: the
editor-size picture first, then the full one. An open order asks for a new version
while it is being drawn, so an editor-size photo-warp picture is composed under a lock
of its own: whoever comes second waits for it and reads the stored WebP, and draws it
itself if the first one failed. At startup the worker, not the start-up
itself, requests the orders `waiting_on_seller` names that have versions, which
covers a stop between the save and the drawing; what is drawn already is found by
its remembered digests, with no design decoded.

## Native operational validation

The [integrated native report](features/marigold-20261001/quality-validation.md)
records full-resolution photo comparisons and bounded native experiments under
ADR-0054. Allocation caps and the one-pipeline tensor budget constrain individual
operations; they are not total-process RAM or throughput guarantees. The full
40-percent crop requirement remains conservative. No smaller evidence reuse
margin is certified.

The coordinator owns one GPU and one CPU lane. Worker numerical operations use
four Torch threads; host OpenCV currently inherits its machine-dependent default.
Graceful coordinator close finishes active phases before closing the worker.
The worker's 15-second shutdown grace therefore starts after active coordinator
work has finished. A stalled active model call relies on the separate 900-second
watchdog. Neither duration is a normal-operation latency promise.
