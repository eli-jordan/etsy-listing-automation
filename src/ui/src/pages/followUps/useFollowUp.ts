import { useCallback, useEffect, useRef, useState } from "react";
import { getFollowUp, type FollowUpRow } from "../../api/followUps";

/** One order's follow-ups, loaded again whenever the window regains focus (back from sending
 * on Etsy). `row` is `null` once loaded when the app doesn't follow the order up. */
export function useFollowUp(receipt: number) {
  const [row, setRow] = useState<FollowUpRow | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  // Numbered, so a slow load from an earlier focus can't land over a newer one.
  const latest = useRef(0);

  const load = useCallback(() => {
    const ticket = ++latest.current;
    getFollowUp(receipt)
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
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [load]);

  const show = useCallback((next: FollowUpRow) => {
    latest.current++;
    setRow(next);
  }, []);

  return { row, loaded, error, show, reload: load };
}
