import { startRun } from "../../api/runs";
import { runReviewUrl } from "./reviewRunAction";

export const NOT_STARTED = "Could not start a deploy of this batch's approved listings.";

/** Plans a deploy of the batch's approved listings. Answers the address of its page, or of the
 * deploy's that already has them. */
export const startBatchDeploy = async (batchId: string): Promise<string> =>
  runReviewUrl(await startRun({ kind: "plan", scope: "batch", batch_id: batchId, publish: false }));
