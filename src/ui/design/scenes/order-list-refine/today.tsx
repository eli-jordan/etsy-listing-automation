import { useLayoutEffect, useRef } from "react";
import { ordersQuery } from "../../../src/api/queries";
import { OrdersPage } from "../../../src/pages/OrdersPage";
import { queryClient } from "../../../src/shell/query";
import { ORDERS, PICTURE } from "./_fixtures";
import { PhoneShell } from "./_shell";

export const meta = {
  title: "Today",
  viewport: "mobile",
  description: "The phone Orders page as the app builds it now: its real page component over the scene's orders.",
};

queryClient.setQueryDefaults(ordersQuery.queryKey, { staleTime: Infinity });
queryClient.setQueryData(ordersQuery.queryKey, {
  orders: ORDERS,
  needs_you: ORDERS.filter((row) => row.group === "needs_you").length,
  synced_at: new Date(Date.now() - 14 * 60_000).toISOString(),
  sync_error: null,
  intake_alert: null,
  extension_alert: null,
});

/** The page asks the server for a custom order's photo; here it comes from the assets. */
function usePictures() {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const swap = () => {
      root.current!.querySelectorAll("img").forEach((img) => {
        const receipt = /\/orders\/(\d+)\//.exec(img.src)?.[1];
        if (receipt) img.src = PICTURE[Number(receipt)]!;
      });
    };
    swap();
    const watch = new MutationObserver(swap);
    watch.observe(root.current!, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, []);
  return root;
}

export default function Frame() {
  const root = usePictures();
  return (
    <div ref={root}>
      <PhoneShell>
        <OrdersPage />
      </PhoneShell>
    </div>
  );
}
