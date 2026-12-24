import { createContext, useContext, useSyncExternalStore } from "react";

export const PHONE_LANDSCAPE_QUERY =
  "(pointer: coarse) and (orientation: landscape) and (max-height: 500px)";

export const PHONE_QUERY = `(max-width: 700px), ${PHONE_LANDSCAPE_QUERY}`;

/** Where a batch's review has no room for its two columns and takes its phone layout. */
export const REVIEW_PHONE_QUERY = `(width < 940px), ${PHONE_LANDSCAPE_QUERY}`;

/** Given `true` by a page that has its phone layout in windows wider than a phone's: the sheets and
 * the swipes in it are a phone's there too. The rules in `phone/*.css` are not. */
export const PhoneLayout = createContext(false);

function mediaQuery(query: string): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  return window.matchMedia(query);
}

export function useMedia(query: string): boolean {
  const subscribe = (onChange: () => void) => {
    const list = mediaQuery(query);
    if (!list) return () => {};
    list.addEventListener("change", onChange);
    return () => list.removeEventListener("change", onChange);
  };
  return useSyncExternalStore(
    subscribe,
    () => mediaQuery(query)?.matches ?? false,
    () => false,
  );
}

export function useIsPhone(): boolean {
  const isLaidOut = useContext(PhoneLayout);
  return useMedia(PHONE_QUERY) || isLaidOut;
}

export function useIsPhoneLandscape(): boolean {
  return useMedia(PHONE_LANDSCAPE_QUERY);
}
