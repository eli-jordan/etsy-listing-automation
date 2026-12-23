import { useEffect, useRef } from "react";
import { client } from "../../api/client";
import { orderPath, type OrderPage } from "../../api/orders";
import { startWait, type Wait } from "../../telemetry/waits";
import type { Order } from "./versionUrls";
import { type Expected, useReceiptAction } from "./useOrderPage";

/** The page once `version` is picked. A version the server no longer lets the seller pick
 * leaves it as it is. */
function picked(version: string): Expected {
  return (page: OrderPage) => {
    const { custom, next_step: step } = page;
    const label = custom?.presentation.send_labels[version];
    if (!custom || label === undefined) return page;
    const { primary, message } = step;
    const review = custom.presentation.review_labels[version];
    return {
      ...page,
      next_step: {
        ...step,
        ...(primary && { primary: { ...primary, label } }),
        ...(message?.does === "review" && review && { message: { ...message, review } }),
      },
      custom: { ...custom, order: { ...custom.order, current_version: version } },
    };
  };
}

/** Makes a version the one the proof carries: on the page at once, then on the server. */
export function usePickVersion({ receipt, current_version: current }: Order) {
  const { run, refusal } = useReceiptAction(receipt);
  const wait = useRef<Wait | null>(null);
  useEffect(() => {
    wait.current?.done();
    wait.current = null;
  }, [current]);
  const pick = (version: string) => {
    if (version === current) return;
    wait.current?.replaced();
    wait.current = startWait("pick version");
    void run(
      () =>
        client.POST("/api/orders/{receipt}/current-version", {
          ...orderPath(receipt),
          body: { version },
        }),
      picked(version),
    );
  };
  return { pick, refusal };
}
