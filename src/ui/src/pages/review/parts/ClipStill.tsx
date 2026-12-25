import { useContext, useEffectEvent, useLayoutEffect, useRef } from "react";
import { forgetStill, stillOf, toShow } from "../heldStills";
import { Board } from "../pictureBoard";
import type { Pictures } from "../reviewRules";

/** A clip's still, there at once when it was drawn ahead. */
export function ClipStill({
  url,
  place,
  fit = "cover",
  onError,
}: {
  url: string;
  /** What the picture board calls the tile it is in; `null` where nobody waits for it. */
  place: string | null;
  fit?: "cover" | "contain";
  onError: () => void;
}) {
  const board = useContext(Board);
  const box = useRef<HTMLSpanElement>(null);
  const failed = useEffectEvent(onError);
  useLayoutEffect(() => {
    const still = stillOf(url);
    const say = (state: Pictures | null) => place !== null && board.set(place, state);
    const show = () => {
      say(still.canvas ? "loaded" : "failed");
      if (still.canvas) return box.current?.replaceChildren(toShow(still.canvas));
      forgetStill(url);
      failed();
    };
    let stop = () => {};
    if (still.state === "coming") {
      say("loading");
      stop = still.whenSettled(show);
    } else show();
    return () => {
      stop();
      say(null);
    };
  }, [board, place, url]);
  return (
    <span
      ref={box}
      className={`block size-full [&>canvas]:block [&>canvas]:size-full ${fit === "cover" ? "[&>canvas]:object-cover" : "[&>canvas]:object-contain"}`}
    />
  );
}
