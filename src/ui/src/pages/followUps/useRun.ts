import { useState } from "react";
import type { FollowUpRow } from "../../api/followUps";
import { announceOrdersChanged } from "../orders/useOrderList";

export type Run = (action: () => Promise<FollowUpRow>) => void;

/** Runs a follow-up action, then hands the order the server answers with to `onChange` and
 * tells the Orders list it changed. */
export function useRun(onChange?: (row: FollowUpRow) => void) {
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState("");
  const run: Run = (action) => {
    setBusy(true);
    setRefusal("");
    action()
      .then((row) => {
        onChange?.(row);
        announceOrdersChanged();
      })
      .catch((failure: unknown) =>
        setRefusal(failure instanceof Error ? failure.message : "That didn't work."),
      )
      .finally(() => setBusy(false));
  };
  return { busy, refusal, run };
}
