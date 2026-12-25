import { useEffectEvent, useLayoutEffect, useRef } from "react";
import { forgetStill, stillOf } from "../heldStills";

/** A clip's still, there at once when it was drawn ahead. */
export function ClipStill({ url, onError }: { url: string; onError: () => void }) {
  const place = useRef<HTMLSpanElement>(null);
  const failed = useEffectEvent(onError);
  useLayoutEffect(() => {
    const still = stillOf(url);
    const show = () => {
      if (still.canvas) return place.current?.replaceChildren(still.canvas);
      forgetStill(url);
      failed();
    };
    if (still.canvas) show();
    else return still.whenSettled(show);
  }, [url]);
  return (
    <span
      ref={place}
      className="block size-full [&>canvas]:block [&>canvas]:size-full [&>canvas]:object-cover"
    />
  );
}
