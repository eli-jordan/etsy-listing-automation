import { useCallback, useEffect, useRef, useState } from "react";
import { listFollowUps, type FollowUpList } from "../../api/followUps";

const FOLLOW_UPS_CHANGED = "follow-ups-changed";

/** A follow-up changed here; lists and the nav badge load again. */
export function announceFollowUpsChanged(): void {
  window.dispatchEvent(new Event(FOLLOW_UPS_CHANGED));
}

/** The follow-ups, loaded again when the window regains focus (back from sending on Etsy) or
 * a follow-up changes here. */
export function useFollowUps() {
  const [list, setList] = useState<FollowUpList | null>(null);
  const [error, setError] = useState("");

  // Numbered, so a slow load from an earlier focus can't land over a newer one.
  const latest = useRef(0);
  const load = useCallback(() => {
    const ticket = ++latest.current;
    listFollowUps()
      .then((loaded) => {
        if (ticket !== latest.current) return;
        setList(loaded);
        setError("");
      })
      .catch(() => ticket === latest.current && setError("The follow-ups could not be loaded."));
  }, []);

  const replace = useCallback((next: FollowUpList) => {
    latest.current++;
    setList(next);
    setError("");
  }, []);

  useEffect(() => {
    load();
    window.addEventListener("focus", load);
    window.addEventListener(FOLLOW_UPS_CHANGED, load);
    return () => {
      window.removeEventListener("focus", load);
      window.removeEventListener(FOLLOW_UPS_CHANGED, load);
    };
  }, [load]);

  return { list, setList: replace, error };
}
