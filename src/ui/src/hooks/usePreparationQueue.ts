import { listPreparationJobs, type PreparationJob } from "../api/preparation";
import { useData } from "../shell/query";

const NO_JOBS: PreparationJob[] = [];

const unfinished = (jobs: PreparationJob[]) =>
  jobs.filter((j) => j.phase === "queued" || j.phase === "running" || j.phase === "cancelling");

/** The preparation jobs not finished yet, read every 3 s. A failed read keeps the last ones: the
 * selected editor's status gives the actionable error. */
export function usePreparationQueue(): PreparationJob[] {
  return (
    useData({
      queryKey: ["preparation-jobs"],
      queryFn: listPreparationJobs,
      select: unfinished,
      refetchInterval: 3000,
    }).data ?? NO_JOBS
  );
}
