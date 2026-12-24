# Documentation

Start with the [getting-started guide](guides/getting-started.md) to use the
tool, or [account and workspace setup](guides/setup.md) to connect a real shop.
The root [README](../README.md) covers installation and contributor commands;
[AGENTS.md](../AGENTS.md) holds instructions for coding agents.

| Kind | Purpose | Entry point |
|---|---|---|
| Guides | Tasks a person can follow | [Getting started](guides/getting-started.md), [setup](guides/setup.md), [restoring a backup](guides/restore-a-backup.md), [moving the workspace out of iCloud Drive](guides/migrate-the-workspace-out-of-icloud.md), [the Chrome extension](guides/chrome-extension.md), [notifications on the iPhone](guides/iphone-notifications.md), [performance timings](guides/performance-timings.md), [weekly Pinterest pins](guides/pinterest-pins.md) |
| Architecture | Current modules, data flow and development invariants | [Architecture](architecture.md) |
| Decisions | Rationale for choices that are costly to reverse | [ADR index](adr/README.md) |
| Reference | Current conventions needed to interpret configuration and deployment | [Reference index](reference/README.md) |
| Features | Requirements, optional interaction contracts and delivery plans | Feature table below |
| Research | Dated API investigations and measured findings | [Research table](#research) |
| History | Original broad plans preserved for context | [Historical documents](#history) |

## Features

A feature folder is named `<topic>-YYYYMMDD`, using the date its first document
was created. `spec.md` describes requirements, `interactions.md` describes the
optional UI contract, and `plan.md` records the implementation sequence. Shipped
plans stay beside their feature with links to the delivery PRs. Folder dates
identify the start of the work, not its release date.

| Feature | Specification | Interactions | Plan |
|---|---|---|---|
| Multi-placement rendering | [Spec](features/multi-placement-rendering-20260903/spec.md) | — | — |
| Etsy listing integration | [Spec](features/etsy-listing-20260910/spec.md) | — | — |
| Listings UI | [Spec](features/listings-ui-20260915/spec.md) | — | — |
| Listing lifecycle | [Spec](features/listing-lifecycle-20260916/spec.md) | — | — |
| Individual and workspace deploy | [Spec](features/deploy-20260917/spec.md) | [Interactions](features/deploy-20260917/interactions.md) | [Plan](features/deploy-20260917/plan.md) |
| AI SEO | — | [Interactions](features/ai-seo-20260922/interactions.md) | [Plan](features/ai-seo-20260922/plan.md) |
| Market-informed SEO | [Spec](features/market-seo-20260924/spec.md) | [Interactions](features/market-seo-20260924/interactions.md) | [Plan](features/market-seo-20260924/plan.md) |
| Listing videos | — | — | [Plan](features/listing-videos-20260925/plan.md) |
| Listing templates and batch creation | [Spec](features/batch-creation-20260927/spec.md) | [Interactions](features/batch-creation-20260927/interactions.md) | [Plan](features/batch-creation-20260927/plan.md) |
| Multi-artwork listings | [Spec](features/multi-artwork-20260928/spec.md) | [Interactions](features/multi-artwork-20260928/interactions.md) | [Plan](features/multi-artwork-20260928/plan.md) |
| Module structure and shared operations | [Spec](features/module-structure-20260930/spec.md) | — | [Plan](features/module-structure-20260930/plan.md) |
| Marigold mockup rendering | [Spec](features/marigold-20261001/spec.md) | [Interactions](features/marigold-20261001/interactions.md) | [Plan](features/marigold-20261001/plan.md) |
| Test suite quality | [Spec](features/test-suite-quality-20261003/spec.md) | [Preserved interactions](features/test-suite-quality-20261003/interactions.md) | [Plan](features/test-suite-quality-20261003/plan.md) |
| Admin page | Agreed requirements in plan | [Interactions and screenshots](features/admin-page-20261030/interactions.md) | [Plan](features/admin-page-20261030/plan.md), [runtime](features/admin-page-20261030/audit-runtime-fixes.md) and [state](features/admin-page-20261030/audit-state-fixes.md) audit fixes |
| Static analysis | [Spec](features/static-analysis-20261031/spec.md) | — | [Plan](features/static-analysis-20261031/plan.md) |
| Mockup template rename | [Spec](features/template-rename-20261105/spec.md) | | |
| Per-listing template positions | [Spec](features/template-positions-20261102/spec.md) | [Interactions](features/template-positions-20261102/interactions.md) | [Plan](features/template-positions-20261102/plan.md) |
| Mockup template labels | [Spec](features/template-labels-20261106/spec.md) | [Interactions](features/template-labels-20261106/interactions.md) | [Plan](features/template-labels-20261106/plan.md) |
| Workspace backup | [Spec](features/workspace-backup-20261123/spec.md) | [Interactions](features/workspace-backup-20261123/interactions.md) | [Plan](features/workspace-backup-20261123/plan.md) |
| Batches section and adding designs | [Spec](features/batches-section-20261201/spec.md) | [Interactions](features/batches-section-20261201/interactions.md) | [Plan](features/batches-section-20261201/plan.md) |
| Order follow-ups | [Spec](features/order-follow-ups-20261204/spec.md) | [Spec, *What the seller sees*](features/order-follow-ups-20261204/spec.md#what-the-seller-sees) | — |
| Customizable designs | [Draft design](features/customizable-designs-20261201/design.md) , [spikes](features/customizable-designs-20261201/spikes.md) and [spike report](features/customizable-designs-20261201/spike-report.md), [technical design](features/customizable-designs-20261201/technical-design.md) | [Interactions](features/customizable-designs-20261201/interactions.md) | [Plan](features/customizable-designs-20261201/plan.md) |
| Push notifications | [Spec](features/push-notifications-20261208/spec.md) | [Interactions](features/push-notifications-20261208/interactions.md) | [Plan](features/push-notifications-20261208/plan.md) |
| Sending from the order's timeline | [Spec](features/remote-send-20261221/spec.md) | [Spec, *What the seller sees*](features/remote-send-20261221/spec.md#what-the-seller-sees) | — |
| Layer editor | [Spec](features/layer-editor-20261213/spec.md) and [technical design](features/layer-editor-20261213/technical-design.md) | [Interactions](features/layer-editor-20261213/interactions.md) | [Plan](features/layer-editor-20261213/plan.md) |
| SQLite workspace storage | [Spec](features/sqlite-storage-20261217/spec.md) and [technical design](features/sqlite-storage-20261217/technical-design.md) | — | [Plan](features/sqlite-storage-20261217/plan.md) |
| Performance follow-up | [PR 1](features/perf-follow-up-20261218/01-scene-preview-webp-fast-path.md), [PR 2](features/perf-follow-up-20261218/02-preparation-jobs-cache.md), [PR 3](features/perf-follow-up-20261218/03-image-editor-canvas-perf.md), [PR 4](features/perf-follow-up-20261218/04-readiness-and-facts-cache.md), [PR 5](features/perf-follow-up-20261218/05-cache-bypasses-and-frontend-polish.md) | — | [Plan](features/perf-follow-up-20261218/plan.md) |
| Phone listing editor | [Spec](features/phone-listing-editor-20261219/spec.md) | [Interactions](features/phone-listing-editor-20261219/interactions.md) | [Plan](features/phone-listing-editor-20261219/plan.md) |
| Weekly Pinterest pins | [Spec](features/pinterest-pins-20261220/spec.md) and [technical design](features/pinterest-pins-20261220/technical-design.md) | [Interactions](features/pinterest-pins-20261220/interactions.md) | [Plan](features/pinterest-pins-20261220/plan.md), [first-week check](features/pinterest-pins-20261220/check.md) |
| Faster orders and a new look | [Spec](features/faster-orders-new-look-20261222/spec.md) and [technical design](features/faster-orders-new-look-20261222/technical-design.md) | [Interactions](features/faster-orders-new-look-20261222/interactions.md) | [Plan](features/faster-orders-new-look-20261222/plan.md) |
| Reviewing a batch | [Spec](features/batch-review-20261224/spec.md) and [technical design](features/batch-review-20261224/technical-design.md), [how the design was reached](features/batch-review-20261224/report.md) | [Interactions](features/batch-review-20261224/interactions.md) | [Plan](features/batch-review-20261224/plan.md) |

Test suite quality also keeps an [audit-to-delivery map](features/test-suite-quality-20261003/coverage-map.md)
and an [execution record](features/test-suite-quality-20261003/execution.md)
that holds the PR ledger, every replaced or removed case with its lower
oracle, sensitivity results and the matched measurements.

The AI SEO interactions are amended by market-informed SEO and durable batch
proposals; the video requirements also live in the Etsy integration spec.
Batch-creation interactions override that feature's spec where they differ,
and *Reviewing a batch* amends how both describe the review.
An optional document is absent when no separate one was authored; the table
does not imply a missing implementation.

## Research

| Investigation | Contents |
|---|---|
| [Printify–Etsy integration](research/printify-etsy-integration.md) | Native integration, field ownership and API constraints |
| [API findings](research/api-findings.md) | Measured requests, responses and integration surprises |
| [Architecture audit, 2026-09-30](research/architecture-audit-20260930.html) | Current module/dependency inventory, invariant violations, reproductions and proposed repairs |
| [Marigold experiments, 2026-10-01](research/marigold-20261001/README.md) | Native Windows model trials, rendering comparisons, performance data and prototypes |
| [Extra revision pricing, 2026-12](research/extra-revision-pricing-2026-12.md) | What comparable Etsy sellers charge for a revision past the free ones, and the seller's choice of USD 5.50 |
| [Performance timings review, 2026-12-17](research/performance-timings-review-20261217.md) | What the timings hold, which of them mislead, and what to measure next |

Research records evidence from the investigation date. Consult the current
feature requirements and client code for application behaviour; a measurement
does not establish that a vendor endpoint behaves identically today.

## History

The [original PRD](history/prd.md) and [implementation plan](history/implementation-plan.md)
are frozen snapshots of the project-wide plan as of 2026-09-30. Their phases
are historical sequencing, not a statement of what is implemented. Keep their
decision ids intact; new requirements
belong with their feature and new rationale belongs in an ADR.

## Documentation authority

Feature specifications own current product requirements. Architecture describes
current mechanism and development invariants; ADRs record rationale and
constraints behind substantial decisions. Later feature amendments replace
the earlier requirement they explicitly revise. Batch-creation interactions
override that feature's spec where they differ. Keep affected current documents
in agreement when changing behaviour; a shipped implementation plan records
delivery and does not override its feature's requirements.

Research provides dated evidence, and history provides the original project
context. Neither overrides current requirements or decisions. The historical
decision ids remain in the frozen originals, while current citations use
`ADR-NNNN` where the rationale is needed. Smaller rules stay in their owning
specification or reference, or in the code that enforces them, rather than
acquiring a duplicate index row. Code comments carry no rationale; see the
comment policy in [AGENTS.md](../AGENTS.md).

`openapi.json` is generated API reference, exported from FastAPI for the typed
frontend client. Regenerate it from the code rather than editing it here.
