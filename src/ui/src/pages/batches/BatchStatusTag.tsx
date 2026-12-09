import type { CSSProperties } from "react";
import type { BatchIndexEntry, BatchStatus } from "../../api/batches";
import { STATUS_LABELS } from "./batchIndex";
import { Pill, type PillTone } from "../../components/ui/Pill";

const TONE: Record<BatchStatus, PillTone> = {
  staging: "neutral",
  drafting: "accent",
  in_review: "accent",
  complete: "ok",
  stopped: "neutral",
};

export function BatchStatusTag({ status }: { status: BatchStatus }) {
  return (
    <Pill tone={TONE[status]} busy={status === "drafting"}>
      {STATUS_LABELS[status]}
    </Pill>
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
