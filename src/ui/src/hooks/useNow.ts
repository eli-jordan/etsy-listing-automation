import { useEffect, useState } from "react";

const RELATIVE_TIME_TICK_MS = 15_000;

/** The time, read again every `tickMs` while `running`: every 15 s for "2 min ago". */
export function useNow(tickMs = RELATIVE_TIME_TICK_MS, running = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), tickMs);
    return () => clearInterval(id);
  }, [tickMs, running]);
  return now;
}
