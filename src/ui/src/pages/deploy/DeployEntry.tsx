import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { createRun, currentRun, runIdOf } from "../../api/runs";
import { runReviewUrl } from "../batchDeploy/reviewRunAction";
import { TERMINAL_PHASES } from "./runPhases";

/** The run a listing's Deploy opens: one still running or with a result not yet seen,
 * otherwise a fresh plan (or the run already holding the listing). */
async function deployRun(name: string): Promise<string> {
  const run = await currentRun(name);
  if (run !== null && (!TERMINAL_PHASES.has(run.phase) || !run.seen)) return run.id;
  return runIdOf(
    await createRun({ kind: "plan", scope: "listings", listings: [name], publish: false }),
  );
}

/** `/listings/:name/deploy`: a deploy of one listing is a review of one listing, opened
 * on the review page with that listing's drawer open. */
export function DeployEntry() {
  const { name = "" } = useParams<{ name: string }>();
  const navigate = useNavigate();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    deployRun(name)
      .then((id) => {
        if (current) navigate(runReviewUrl(id, name), { replace: true });
      })
      .catch(() => {
        if (current) setFailed(true);
      });
    return () => {
      current = false;
    };
  }, [name, navigate]);

  return (
    failed && (
      <p className="app__status" role="status">
        Could not start a plan. Go back and try again.
      </p>
    )
  );
}
