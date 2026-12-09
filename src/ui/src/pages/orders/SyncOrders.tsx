import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { useState } from "react";
import { client, dataOf } from "../../api/client";
import type { OrderList } from "../../api/orders";
import "./orders.css";
import { errorMessage } from "../../errors";
import { Alert } from "../../components/ui/Alert";

/** **Sync orders**: takes in new receipts and cancellations from Etsy now. */
export function SyncButton({
  onSynced,
  label = "Sync orders",
}: {
  onSynced: (list: OrderList) => void;
  label?: string;
}) {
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

  return (
    <>
      <button
        type="button"
        className="btn btn-ghost"
        title="Fetch new orders and replies from Etsy now (it also runs every hour)"
        disabled={syncing}
        onClick={sync}
      >
        <ArrowsClockwiseIcon aria-hidden="true" />
        {syncing ? "Syncing…" : label}
      </button>
      {error && (
        <p className="app__status m-0" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

/** The banner while the last few order syncs with Etsy all failed; the next sync that works
 * clears it. */
export function IntakeAlert({
  list,
  onSynced,
}: {
  list: OrderList | null;
  onSynced: (list: OrderList) => void;
}) {
  if (!list?.intake_alert) return null;
  return (
    <Alert tone="warn" className="co-intake-alert mb-4 flex-wrap items-center gap-x-3 gap-y-2">
      <p className="m-0 flex-[1_1_20rem] [overflow-wrap:anywhere]">{list.intake_alert}</p>
      <SyncButton onSynced={onSynced} label="Sync now" />
    </Alert>
  );
}
