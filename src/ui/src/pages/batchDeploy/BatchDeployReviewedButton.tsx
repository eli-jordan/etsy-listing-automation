import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { latestRun, startRun } from "../../api/runs";
import { useData } from "../../shell/query";
import { reviewRunAction, runReviewUrl } from "./reviewRunAction";

export function BatchDeployReviewedButton({
  batchId,
  deployable,
  onError,
}: {
  batchId: string;
  deployable: number;
  onError: (message: string) => void;
}) {
  const navigate = useNavigate();
  const { data: current = null } = useData({
    queryKey: ["batch-latest-run", batchId],
    queryFn: () => latestRun({ scope: "batch", batch: batchId }),
    gcTime: 0,
  });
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

  const action = reviewRunAction(current);
  return (
    <>
      {action !== null && current !== null && (
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => navigate(runReviewUrl(current.id))}
        >
          {action.prefix} · {action.label} →
        </button>
      )}
      <button
        type="button"
        className="btn btn-primary"
        disabled={deployable === 0 || starting}
        title={deployable === 0 ? "No reviewed listings have changes to deploy" : undefined}
        onClick={() => void start()}
      >
        Deploy reviewed ({deployable})
      </button>
    </>
  );
}
