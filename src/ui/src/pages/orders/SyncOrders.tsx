import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import type { OrderList } from "../../api/orders";
import "./orders.css";
import { SYNC_TITLE, useSync } from "./useSync";
import { Alert } from "../../components/ui/Alert";

/** **Sync orders**, with why it failed beside it. */
export function SyncButton({
  onSynced,
  label = "Sync orders",
}: {
  onSynced: (list: OrderList) => void;
  label?: string;
}) {
  const { syncing, sync, error } = useSync(onSynced);
  return (
    <>
      <button
        type="button"
        className="btn btn-ghost"
        title={SYNC_TITLE}
        disabled={syncing}
        aria-busy={syncing}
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
