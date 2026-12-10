import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { latestRun, startRun } from "../../api/runs";
import { useData } from "../../shell/query";
import { reviewRunAction, runReviewUrl } from "./reviewRunAction";

function useLatestRun(batchId: string) {
  return (
    useData({
      queryKey: ["batch-latest-run", batchId],
      queryFn: () => latestRun({ scope: "batch", batch: batchId }),
      gcTime: 0,
    }).data ?? null
  );
}

/** The batch's latest deploy (its progress, review or result) while running or not yet seen. */
export function BatchRunStatus({
  batchId,
  className = "",
}: {
  batchId: string;
  className?: string;
}) {
  const navigate = useNavigate();
  const current = useLatestRun(batchId);
  const action = reviewRunAction(current);
  if (action === null || current === null) return null;
  return (
    <button
      type="button"
      className={`btn btn-secondary ${className}`}
      onClick={() => navigate(runReviewUrl(current.id))}
    >
      {action.prefix} · {action.label} →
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
}: {
  batchId: string;
  deployable: number;
  onError: (message: string) => void;
  compact?: boolean;
}) {
  const navigate = useNavigate();
  const [starting, setStarting] = useState(false);

  async function start() {
    setStarting(true);
    onError("");
    try {
      const id = await startRun({
        kind: "plan",
        scope: "batch",
        batch_id: batchId,
        publish: false,
      });
      navigate(runReviewUrl(id));
    } catch {
      onError("Could not start a deploy of this batch's reviewed listings.");
    } finally {
      setStarting(false);
    }
  }

  return (
    <button
      type="button"
      className={`btn btn-primary ${compact ? "min-h-[44px] rounded-pill whitespace-nowrap" : ""}`}
      disabled={deployable === 0 || starting}
      title={deployable === 0 ? "No reviewed listings have changes to deploy" : undefined}
      aria-label={`Deploy reviewed (${deployable})`}
      onClick={() => void start()}
    >
      {compact ? `Deploy (${deployable})` : `Deploy reviewed (${deployable})`}
    </button>
  );
}

export function BatchDeployReviewedButton(props: {
  batchId: string;
  deployable: number;
  onError: (message: string) => void;
}) {
  return (
    <>
      <BatchRunStatus batchId={props.batchId} />
      <BatchDeployButton {...props} />
    </>
  );
}
