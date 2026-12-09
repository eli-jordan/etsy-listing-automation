import { useState } from "react";
import type { OrderPage } from "../../api/orders";
import { announceOrdersChanged } from "../orders/useOrderList";
import { errorMessage } from "../../errors";

export type Run = (action: () => Promise<OrderPage>) => void;

/** Runs a follow-up action, then hands the order page the server answers with to `onChange` and
 * tells the Orders list it changed. */
export function useRun(onChange?: (page: OrderPage) => void) {
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState("");
  const run: Run = (action) => {
    setBusy(true);
    setRefusal("");
    action()
      .then((page) => {
        onChange?.(page);
        announceOrdersChanged();
      })
      .catch((failure: unknown) => setRefusal(errorMessage(failure, "That didn't work.")))
      .finally(() => setBusy(false));
  };
  return { busy, refusal, run };
}
