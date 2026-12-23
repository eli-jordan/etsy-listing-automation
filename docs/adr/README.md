# Architecture decisions

Accepted decisions extracted from the original PRD and implementation plan.
The numbering follows the commit that first introduced each decision, with
ties resolved by document order. Amendments are folded into the current
decision rather than given a second number.

Each linked file explains a decision and its rationale. This index contains no
second summary of the same decision. Smaller rules belong in the feature
specification or current reference that owns them.

Cite `ADR-NNNN` when a choice needs its rationale; keep the comment
self-contained when it already explains the rule. Historical decision ids
remain in the [original PRD](../history/prd.md) and
[original plan](../history/implementation-plan.md), which are frozen context.
When revisiting a decision, update its record explicitly and keep its history
so the trade-off remains visible.

| ADR | Decision | First recorded |
|---|---|---|
| 0001 | [Let Printify create the Etsy listing](0001-let-printify-create-the-etsy-listing.md) | 2026-09-03 |
| 0002 | [Converge through a lockfile and plan/apply](0002-converge-through-a-lockfile-and-plan-apply.md) | 2026-09-03 |
| 0003 | [AI proposes copy; the seller accepts it](0003-ai-proposes-copy-the-seller-accepts-it.md) | 2026-09-03 |
| 0004 | [Map mockup colours by filename convention](0004-map-mockup-colours-by-filename-convention.md) | 2026-09-03 |
| 0005 | [Resolve provider and blueprint references by stable names](0005-resolve-provider-and-blueprint-references-by-stable-names.md) | 2026-09-03 |
| 0006 | [Require an explicit currency on every price](0006-require-an-explicit-currency-on-every-price.md) | 2026-09-03 |
| 0007 | [Order stages in a fixed pipeline](0007-order-stages-in-a-fixed-pipeline.md) | 2026-09-03 |
| 0008 | [Store applied documents and emit shared changes](0008-store-applied-documents-and-emit-shared-changes.md) | 2026-09-03 |
| 0009 | [Keep writes synchronous and sequential](0009-keep-writes-synchronous-and-sequential.md) | 2026-09-03 |
| 0010 | [Separate behavioural fakes from wire contracts](0010-separate-behavioural-fakes-from-wire-contracts.md) | 2026-09-03 |
| 0011 | [Generate the frontend API contract](0011-generate-the-frontend-api-contract.md) | 2026-09-03 |
| 0012 | [Render with pure passes and pinned dependencies](0012-render-with-pure-passes-and-pinned-dependencies.md) | 2026-09-03 |
| 0013 | [Keep workspace data separate from the application](0013-keep-workspace-data-separate-from-the-application.md) | 2026-09-03 |
| 0014 | [Make mockup template kinds explicit](0014-make-mockup-template-kinds-explicit.md) | 2026-09-03 |
| 0015 | [Select mockups explicitly in listing media](0015-select-mockups-explicitly-in-listing-media.md) | 2026-09-03 |
| 0016 | [Isolate undocumented manufacturing costs](0016-isolate-undocumented-manufacturing-costs.md) | 2026-09-05 |
| 0017 | [Refuse automated garment replacement](0017-refuse-automated-garment-replacement.md) | 2026-09-08 |
| 0018 | [Gate design resolution against the print area](0018-gate-design-resolution-against-the-print-area.md) | 2026-09-08 |
| 0019 | [Send channel-currency minor units to Printify](0019-send-channel-currency-minor-units-to-printify.md) | 2026-09-08 |
| 0020 | [Keep retail currency unchanged during apply](0020-keep-retail-currency-unchanged-during-apply.md) | 2026-09-08 |
| 0021 | [Assign one writer to each remote field](0021-assign-one-writer-to-each-remote-field.md) | 2026-09-08 |
| 0022 | [Put real listing copy on the Printify product](0022-put-real-listing-copy-on-the-printify-product.md) | 2026-09-08 |
| 0023 | [Guard the create-success-then-crash window](0023-guard-the-create-success-then-crash-window.md) | 2026-09-08 |
| 0024 | [Share transport while separating client authority](0024-share-transport-while-separating-client-authority.md) | 2026-09-09 |
| 0025 | [Separate credentials from workspace configuration](0025-separate-credentials-from-workspace-configuration.md) | 2026-09-09 |
| 0026 | [Use minimal Etsy scopes and a fixed loopback callback](0026-use-minimal-etsy-scopes-and-a-fixed-loopback-callback.md) | 2026-09-09 |
| 0027 | [Persist rotating OAuth credentials before use](0027-persist-rotating-oauth-credentials-before-use.md) | 2026-09-09 |
| 0028 | [Declare the actual production partner explicitly](0028-declare-the-actual-production-partner-explicitly.md) | 2026-09-10 |
| 0029 | [Observe processing time without replacing inventory](0029-observe-processing-time-without-replacing-inventory.md) | 2026-09-10 |
| 0030 | [Choose variation images by an explicit template](0030-choose-variation-images-by-an-explicit-template.md) | 2026-09-10 |
| 0031 | [Sync media by hashes and an ordered image-id manifest](0031-sync-media-by-hashes-and-an-ordered-image-id-manifest.md) | 2026-09-10 |
| 0032 | [Assert the shipping profile on Etsy](0032-assert-the-shipping-profile-on-etsy.md) | 2026-09-10 |
| 0033 | [Resolve Etsy shop reference data once per run](0033-resolve-etsy-shop-reference-data-once-per-run.md) | 2026-09-10 |
| 0034 | [Thread newly created remote ids through the run](0034-thread-newly-created-remote-ids-through-the-run.md) | 2026-09-10 |
| 0035 | [Delete never-live listings; retire published ones](0035-delete-never-live-listings-retire-published-ones.md) | 2026-09-16 |
| 0036 | [Retract drafts through the connected Printify product](0036-retract-drafts-through-the-connected-printify-product.md) | 2026-09-16 |
| 0037 | [Record every successful stage of a partial apply](0037-record-every-successful-stage-of-a-partial-apply.md) | 2026-09-17 |
| 0038 | [Expose stage facts; let the frontend compose the view](0038-expose-stage-facts-let-the-frontend-compose-the-view.md) | 2026-09-17 |
| 0039 | [Replan before applying a reviewed fingerprint](0039-replan-before-applying-a-reviewed-fingerprint.md) | 2026-09-17 |
| 0040 | [Promote matching full-size previews during apply](0040-promote-matching-full-size-previews-during-apply.md) | 2026-09-17 |
| 0041 | [Run UI deployments as server-side resources](0041-run-ui-deployments-as-server-side-resources.md) | 2026-09-17 |
| 0042 | [Apply exactly the workspace set that was reviewed](0042-apply-exactly-the-workspace-set-that-was-reviewed.md) | 2026-09-21 |
| 0043 | [Save named listings even when incomplete](0043-save-named-listings-even-when-incomplete.md) | 2026-09-24 |
| 0044 | [Use market evidence for wording rather than facts](0044-use-market-evidence-for-wording-rather-than-facts.md) | 2026-09-24 |
| 0045 | [Model images and videos as one gallery](0045-model-images-and-videos-as-one-gallery.md) | 2026-09-25 |
| 0046 | [Use workspace and owner roots for path references](0046-use-workspace-and-owner-roots-for-path-references.md) | 2026-09-26 |
| 0047 | [Create ordinary listings from template snapshots](0047-create-ordinary-listings-from-template-snapshots.md) | 2026-09-27 |
| 0048 | [Dispatch batch AI through the existing runner](0048-dispatch-batch-ai-through-the-existing-runner.md) | 2026-09-27 |
| 0049 | [Keep the latest proposal in server cache](0049-keep-the-latest-proposal-in-server-cache.md) | 2026-09-27 |
| 0050 | [Give UI deploy precedence over AI work](0050-give-ui-deploy-precedence-over-ai-work.md) | 2026-09-27 |
| 0051 | [Bound uploads and inspect archive entries](0051-bound-uploads-and-inspect-archive-entries.md) | 2026-09-27 |
| 0052 | [Separate core from transport adapters](0052-separate-core-from-transport-adapters.md) | 2026-09-30 |
| 0053 | [Resolve artwork once per listing](0053-resolve-artwork-once-per-listing.md) | 2026-09-28 |
| 0054 | [Prepare durable mockup maps before rendering](0054-prepare-durable-mockup-maps-before-rendering.md) | 2026-10-01 |
| 0055 | [Preserve YAML source when editing](0055-preserve-yaml-source-when-editing.md) | 2026-10-30 |
| 0056 | [Configure AI providers per workspace](0056-configure-ai-providers-per-workspace.md) | 2026-10-30 |
| 0057 | [Bound AI attempts and runs](0057-bound-ai-attempts-and-runs.md) | 2026-10-30 |
| 0058 | [Allow per-listing template positions within limits](0058-allow-per-listing-template-positions-within-limits.md) | 2026-11-02 |
| 0059 | [Deploy a batch's reviewed listings as their own scope](0059-deploy-a-batchs-reviewed-listings-as-their-own-scope.md) | 2026-11-24 |
| 0060 | [Back up the workspace with restic from the app](0060-back-up-the-workspace-with-restic-from-the-app.md) | 2026-11-23 |
| 0061 | [Group backup retention by workspace ID](0061-group-backup-retention-by-workspace-id.md) | 2026-11-24 |
| 0062 | [Keep Printify's placement unless the listing pins one](0062-keep-printify-placement-unless-the-listing-pins-one.md) | 2026-12-01 |
| 0063 | [Keep custom orders as workspace records](0063-keep-custom-orders-as-workspace-records.md) | 2026-12-02 |
| 0064 | [Deploy custom listings through their own stage set](0064-deploy-custom-listings-through-their-own-stage-set.md) | 2026-12-02 |
| 0065 | [Run design work as T3 agent sessions](0065-run-design-work-as-t3-agent-sessions.md) | 2026-12-02 |
| 0066 | [Ship a Chrome extension as a local client](0066-ship-a-chrome-extension-as-a-local-client.md) | 2026-12-02 |
| 0067 | [Run timed jobs with APScheduler](0067-run-timed-jobs-with-apscheduler.md) | 2026-12-02 |
| 0068 | [Upscale print files with a pinned realesrgan-ncnn-vulkan](0068-upscale-print-files-with-pinned-realesrgan-ncnn-vulkan.md) | 2026-12-02 |
| 0069 | [Keep the buyer conversation in one record per receipt](0069-keep-the-buyer-conversation-in-one-record-per-receipt.md) | 2026-12-06 |
| 0070 | [Keep one order record per receipt](0070-keep-one-order-record-per-receipt.md) | 2026-12-08 |
| 0071 | [Keep app records in .state, derived data in .cache](0071-keep-app-records-in-state-derived-data-in-cache.md) | 2026-12-08 |
| 0072 | [Push to the iPhone from a minute job over Declarative Web Push](0072-push-to-the-iphone-from-a-minute-job.md) | 2026-12-08 |
| 0073 | [Retire the one-off workspace migrations](0073-retire-the-one-off-workspace-migrations.md) | 2026-12-09 |
| 0074 | [One order page payload for every receipt](0074-one-order-page-payload.md) | 2026-12-09 |
| 0075 | [Keep each deploy run's view on the server](0075-keep-each-deploy-runs-view-on-the-server.md) | 2026-12-09 |
| 0076 | [Record the app's timings in a local SQLite file](0076-record-the-apps-timings-in-a-local-sqlite-file.md) | 2026-12-17 |
| 0077 | [Show the timings in a pinned Grafana that runs on demand](0077-show-the-timings-in-a-pinned-grafana.md) | 2026-12-17 |
| 0078 | [Store workspace state and metadata caches in SQLite](0078-store-workspace-state-and-caches-in-sqlite.md) | 2026-12-17 |
| 0079 | [Build Pinterest pin weeks with an agent and post them by bulk CSV](0079-build-pinterest-pin-weeks-with-an-agent-and-post-by-bulk-csv.md) | 2026-12-21 |
| 0080 | [Send the messages the seller approves from the extension](0080-send-the-messages-the-seller-approves-from-the-extension.md) | 2026-12-21 |
