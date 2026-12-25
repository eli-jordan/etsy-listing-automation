import { useEffect } from "react";
import { type BlockerFunction, useBlocker } from "react-router-dom";

/** Has the ways out that `holds` names wait for `leave`, which says whether they may be taken.
 * Another way out taken meanwhile replaces the first. `leave` has to stay the same function. */
export function useHeldLeaving(holds: BlockerFunction, leave: () => Promise<boolean>) {
  const blocker = useBlocker(holds);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    let latest = true;
    void leave().then((may) => {
      if (!latest) return;
      if (may) blocker.proceed();
      else blocker.reset();
    });
    return () => {
      latest = false;
    };
  }, [blocker, leave]);
}
