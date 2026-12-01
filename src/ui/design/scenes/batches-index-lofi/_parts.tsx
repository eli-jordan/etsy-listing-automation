// Small wireframe pieces the three directions share: status tag, failure count, progress meters.
import { STATUS_LABEL, type BatchFixture } from "./_fixtures";

export const SCENE = "batches-index-lofi";
export const ADD = `${SCENE}/add-designs`;
/** The existing batch page and New batch flow live on the Batch Listing Creation board. */
export const BATCH_PAGE = "batch-create-lofi/batch-summary";
export const STAGING_PAGE = "batch-create-lofi/staging";
export const NEW_BATCH = "batch-create-lofi/new-batch";

export function StatusTag({ batch }: { batch: BatchFixture }) {
  const cls =
    batch.status === "complete"
      ? "wf-tag wf-tag--solid"
      : batch.status === "staging"
        ? "wf-tag wf-tag--dashed"
        : "wf-tag";
  return (
    <span className={cls}>
      {batch.status === "drafting" && "◌ "}
      {STATUS_LABEL[batch.status]}
    </span>
  );
}

export function Failures({ batch }: { batch: BatchFixture }) {
  if (batch.failures === 0) return null;
  return (
    <span className="wf-alert">
      {batch.failures} {batch.failures === 1 ? "needs" : "need"} retry
    </span>
  );
}

function Meter({ label, n, of }: { label: string; n: number; of: number }) {
  return (
    <div className="wf-meter">
      <span className="wf-muted">{label}</span>
      <span className="wf-bar">
        <span style={{ width: of === 0 ? 0 : `${(n / of) * 100}%` }} />
      </span>
      <span>
        {n}/{of}
      </span>
    </div>
  );
}

/** Briefs drafted, listings reviewed, listings live on Etsy. */
export function Meters({ batch }: { batch: BatchFixture }) {
  if (batch.kind === "staging") {
    return (
      <span className="wf-muted wf-small">
        {batch.designs} designs staged, not created yet · kept until {batch.keptUntil}
      </span>
    );
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <Meter label="Briefs" n={batch.drafted} of={batch.listings} />
      <Meter label="Reviewed" n={batch.reviewed} of={batch.listings} />
      <Meter label="Live" n={batch.live} of={batch.listings} />
    </div>
  );
}

/** Where a batch opens: staging sessions go back to staging, batches to their page. */
export function openTarget(batch: BatchFixture): string {
  return batch.kind === "staging" ? STAGING_PAGE : BATCH_PAGE;
}
