import type { UseQueryOptions } from "@tanstack/react-query";
import { latestRun } from "../../api/runs";
import type { RunSummary } from "../../types";
import { useData } from "../../shell/query";
import { reviewRunAction, runReviewUrl } from "./reviewRunAction";

type Follow = Pick<UseQueryOptions<RunSummary | null>, "meta" | "refetchInterval">;

/** The batch's latest deploy while it runs or its result hasn't been looked at, else `null`.
 * `follow`: how to keep up with it. */
export function useBatchRun(batchId: string, follow?: Follow) {
  const { data: run = null } = useData({
    queryKey: ["batch-latest-run", batchId],
    queryFn: () => latestRun({ scope: "batch", batch: batchId }),
    gcTime: 0,
    ...follow,
  });
  const action = reviewRunAction(run);
  return run && action && { ...action, url: runReviewUrl(run.id) };
}
