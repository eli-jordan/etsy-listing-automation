import { useEffect, useState } from "react";
import { picturesLoading } from "../telemetry/quiet";
import { pendingReads } from "../telemetry/session";

const CHECK_MS = 100;

/** Whether the page has everything it shows of `item`, its pictures included, so what comes next
 * can be asked for without holding it up. Looks from when `shown`, and once it is so it stays so
 * for that item. */
export function useAllLoaded(item: string | number, shown = true): boolean {
  const [loaded, setLoaded] = useState<string | number | null>(null);
  useEffect(() => {
    if (!shown) return;
    const timer = setInterval(() => {
      if (pendingReads() > 0 || picturesLoading()) return;
      clearInterval(timer);
      setLoaded(item);
    }, CHECK_MS);
    return () => clearInterval(timer);
  }, [item, shown]);
  return loaded === item;
}
