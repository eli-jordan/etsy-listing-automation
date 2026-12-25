import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import type { Ref } from "react";
import type { OrderList } from "../../api/orders";
import { Tabs } from "../../components/ui/Tabs";
import { useNow } from "../../hooks/useNow";
import { ROUND_TOOL } from "../../phone/roundTool";
import { shortAge, since } from "./orderText";
import { SYNC_TITLE, useSync } from "./useSync";

export type OrdersView = "orders" | "messages";

export type HeadProps = {
  list: OrderList | null;
  setList: (list: OrderList) => void;
  tab: OrdersView;
  pick: (tab: OrdersView) => void;
};

/** **Sync orders** as a round button that says how long ago it last ran. */
function RoundSync({
  syncedAt,
  syncing,
  onSync,
}: {
  syncedAt: string | null;
  syncing: boolean;
  onSync: () => void;
}) {
  const now = useNow();
  const age = syncedAt === null ? "Sync" : shortAge(syncedAt, now);
  return (
    <button
      type="button"
      className={`${ROUND_TOOL} w-[58px] flex-col gap-[1px] text-[10px] leading-none font-bold text-ink-muted [font-variant-numeric:tabular-nums] [&>svg]:size-[17px] [&>svg]:text-text`}
      title={SYNC_TITLE}
      disabled={syncing}
      aria-busy={syncing}
      aria-label={syncing ? "Syncing orders" : "Sync orders"}
      aria-description={syncedAt === null ? undefined : `Last synced ${since(syncedAt, now)}`}
      onClick={onSync}
    >
      <ArrowsClockwiseIcon
        className={syncing ? "motion-safe:animate-[spin_0.9s_linear_infinite]" : ""}
        weight="bold"
        aria-hidden="true"
      />
      <span>{syncing ? "Syncing" : age}</span>
    </button>
  );
}

/** The phone's head, one line: the page's two views are its title, then the open view's own tool
 * (`toolsRef`, where the orders put their search) and **Sync orders**. */
export function PhoneHead({
  list,
  setList,
  tab,
  pick,
  toolsRef,
}: HeadProps & { toolsRef: Ref<HTMLSpanElement> }) {
  const { syncing, error, sync } = useSync(setList);
  return (
    <>
      <div className="orders-head mb-[8px] flex h-[44px] items-center gap-[8px]">
        <h1 className="sr-only">Orders</h1>
        <Tabs
          label="Orders"
          idPrefix="orders"
          value={tab}
          onChange={pick}
          tabs={[
            { id: "orders", label: "Orders" },
            { id: "messages", label: "Follow-ups" },
          ]}
        />
        <span ref={toolsRef} className="contents" />
        <RoundSync syncedAt={list?.synced_at ?? null} syncing={syncing} onSync={sync} />
      </div>
      {error && (
        <p className="app__status m-0" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
