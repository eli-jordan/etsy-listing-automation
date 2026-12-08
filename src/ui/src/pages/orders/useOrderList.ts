import { useCallback, useEffect, useRef, useState } from "react";
import { listOrders, type OrderList } from "../../api/orders";
import { onRefresh } from "../../shell/refresh";

const ORDERS_CHANGED = "orders-changed";

/** Something changed an order's status here; lists and the nav badge load again. */
export function announceOrdersChanged(): void {
  window.dispatchEvent(new Event(ORDERS_CHANGED));
}

/** The orders, loaded again whenever the app comes back to the front, the page is pulled
 * down, or an order changes here. The shell's nav badge passes `page: false`: it is on
 * every page, so it doesn't make a page pullable. */
export function useOrderList({ page = true } = {}) {
  const [list, setList] = useState<OrderList | null>(null);
  const [error, setError] = useState("");

  // Numbered, so a slow load from an earlier focus can't land over a newer one.
  const latest = useRef(0);
  const load = useCallback(() => {
    const ticket = ++latest.current;
    return listOrders()
      .then((loaded) => {
        if (ticket !== latest.current) return;
        setList(loaded);
        setError("");
      })
      .catch(() => ticket === latest.current && setError("The orders could not be loaded."));
  }, []);

  useEffect(() => {
    void load();
    const stop = onRefresh(load, { page });
    const onChanged = () => void load();
    window.addEventListener(ORDERS_CHANGED, onChanged);
    return () => {
      stop();
      window.removeEventListener(ORDERS_CHANGED, onChanged);
    };
  }, [load, page]);

  return { list, setList, error };
}
