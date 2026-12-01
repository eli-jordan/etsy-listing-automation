import type { CSSProperties } from "react";
import type { BatchIndexEntry, BatchStatus } from "../../api/batches";
import { STATUS_LABELS } from "./batchIndex";

const TAG_CLASS: Record<BatchStatus, string> = {
  staging: "tag tag-neutral",
  drafting: "tag tag-accent",
  in_review: "tag tag-accent",
  complete: "tag tag-accent-2",
  stopped: "tag tag-neutral",
};

export function BatchStatusTag({ status }: { status: BatchStatus }) {
  return (
    <span className={TAG_CLASS[status]} style={{ gap: 5 }}>
      {status === "drafting" && (
        <span className="dv-spinner" style={{ width: 9, height: 9, borderWidth: 1.5 }} />
      )}
      {STATUS_LABELS[status]}
    </span>
  );
}

export function Failures({ entry, style }: { entry: BatchIndexEntry; style?: CSSProperties }) {
  if (entry.failures === 0) return null;
  return (
    <span className="bc-status bc-status--error" style={style}>
      <span className="bc-dot bc-dot--error" style={{ marginTop: 5 }} />
      {entry.failures} {entry.failures === 1 ? "needs" : "need"} retry
    </span>
  );
}
