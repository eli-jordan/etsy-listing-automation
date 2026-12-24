import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { NOT_STARTED, startBatchDeploy } from "./startBatchDeploy";
import { useBatchRun } from "./useBatchRun";

/** The batch's latest deploy (its progress, review or result) while running or not yet seen. */
export function BatchRunStatus({
  batchId,
  className = "",
}: {
  batchId: string;
  className?: string;
}) {
  const navigate = useNavigate();
  const run = useBatchRun(batchId);
  if (run === null) return null;
  return (
    <button
      type="button"
      className={`btn btn-secondary ${className}`}
      onClick={() => navigate(run.url)}
    >
      {run.prefix} · {run.label} →
    </button>
  );
}

/** **Deploy reviewed (N)**: plans a deploy of the batch's reviewed listings. `compact` reads
 * Deploy (N), the phone's round button beside the batch's name. */
export function BatchDeployButton({
  batchId,
  deployable,
  onError,
  compact = false,
  isNext = true,
}: {
  batchId: string;
  deployable: number;
  onError: (message: string) => void;
  compact?: boolean;
  /** It is what comes next on its page, and so the filled one. */
  isNext?: boolean;
}) {
  const navigate = useNavigate();
  const [starting, setStarting] = useState(false);

  async function start() {
    setStarting(true);
    onError("");
    try {
      navigate(await startBatchDeploy(batchId));
    } catch {
      onError(NOT_STARTED);
    } finally {
      setStarting(false);
    }
  }

  return (
    <button
      type="button"
      className={`btn ${isNext ? "btn-primary" : "btn-secondary"} ${compact ? "min-h-[44px] rounded-pill whitespace-nowrap" : ""}`}
      disabled={deployable === 0 || starting}
      title={deployable === 0 ? "No reviewed listings have changes to deploy" : undefined}
      aria-label={`Deploy reviewed (${deployable})`}
      onClick={() => void start()}
    >
      {compact ? `Deploy (${deployable})` : `Deploy reviewed (${deployable})`}
    </button>
  );
}
