import { useState } from "react";
import { client, dataOf } from "../../api/client";
import type { OrderList } from "../../api/orders";
import { errorMessage } from "../../errors";

export const SYNC_TITLE = "Fetch new orders and replies from Etsy now (it also runs every hour)";

/** **Sync orders**: takes in new receipts and cancellations from Etsy now. */
export function useSync(onSynced: (list: OrderList) => void) {
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");

  function sync() {
    setSyncing(true);
    setError("");
    dataOf(client.POST("/api/orders/sync"))
      .then(onSynced) // the shared list, so the nav's count of orders that need the seller too
      .catch((failure: unknown) => setError(errorMessage(failure)))
      .finally(() => setSyncing(false));
  }

  return { syncing, error, sync };
}
