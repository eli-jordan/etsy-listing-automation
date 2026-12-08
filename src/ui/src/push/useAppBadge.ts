import { useEffect } from "react";
import { currentSubscription, onPushChanged, pushSupport, showBadge } from "./support";

/** Keeps the Listings icon's badge equal to the needs-you count while the app is open on a
 * subscribed iPhone. Only the shell calls it (interactions, *The badge in the app*); `null`
 * while the count is still loading. */
export function useAppBadge(count: number | null): void {
  useEffect(() => {
    if (count === null) return;
    let live = true;
    const apply = async () => {
      if (pushSupport() !== "available") return;
      const subscribed = (await currentSubscription()) !== null;
      if (live && subscribed) showBadge(count);
    };
    void apply();
    const stop = onPushChanged(() => void apply());
    return () => {
      live = false;
      stop();
    };
  }, [count]);
}
