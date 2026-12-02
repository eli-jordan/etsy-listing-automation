import { useCallback, useEffect, useState } from "react";
import { listOrders, type OrderList } from "../../api/orders";

const ORDERS_CHANGED = "orders-changed";

/** Something changed an order's status here; lists and the nav badge load again. */
export function announceOrdersChanged(): void {
  window.dispatchEvent(new Event(ORDERS_CHANGED));
}

/** The orders, loaded again whenever the window regains focus or an order changes here. */
export function useOrderList() {
  const [list, setList] = useState<OrderList | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    listOrders()
      .then((loaded) => {
        setList(loaded);
        setError("");
      })
      .catch(() => setError("The orders could not be loaded."));
  }, []);

  useEffect(() => {
    load();
    window.addEventListener("focus", load);
    window.addEventListener(ORDERS_CHANGED, load);
    return () => {
      window.removeEventListener("focus", load);
      window.removeEventListener(ORDERS_CHANGED, load);
    };
  }, [load]);

  return { list, setList, error };
}
