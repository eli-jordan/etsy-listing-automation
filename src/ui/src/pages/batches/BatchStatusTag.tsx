import type { BatchIndexEntry, BatchStatus } from "../../api/batches";
import { STATUS_LABELS } from "./batchIndex";
import { Dot, Status } from "./ui";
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

export function Failures({ entry, className }: { entry: BatchIndexEntry; className?: string }) {
  if (entry.failures === 0) return null;
  return (
    <Status tone="error" className={className ?? ""}>
      <Dot tone="error" className="mt-[5px]" />
      {entry.failures} {entry.failures === 1 ? "needs" : "need"} retry
    </Status>
  );
}
