import { useCallback, useEffect, useRef, useState } from "react";
import { getFollowUp, type FollowUpRow } from "../../api/followUps";
import { onRefresh } from "../../shell/refresh";

/** One order's follow-ups, loaded again whenever the app comes back to the front (back from
 * sending on Etsy) or is pulled down. `row` is `null` once loaded when the app doesn't follow the order up. */
export function useFollowUp(receipt: number) {
  const [row, setRow] = useState<FollowUpRow | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  // Numbered, so a slow earlier load can't land over a newer one.
  const latest = useRef(0);

  const load = useCallback(() => {
    const ticket = ++latest.current;
    return getFollowUp(receipt)
      .then((found) => {
        if (ticket !== latest.current) return;
        setRow(found);
        setError("");
      })
      .catch((failure: unknown) => {
        if (ticket !== latest.current) return;
        setError(
          failure instanceof Error ? failure.message : "The follow-ups could not be loaded.",
        );
      })
      .finally(() => ticket === latest.current && setLoaded(true));
  }, [receipt]);

  useEffect(() => {
    void load();
    return onRefresh(load);
  }, [load]);

  const show = useCallback((next: FollowUpRow) => {
    latest.current++;
    setRow(next);
  }, []);

  return { row, loaded, error, show, reload: load };
}
