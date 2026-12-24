import { useContext, useEffectEvent, useLayoutEffect, useRef } from "react";
import { forgetStill, stillOf } from "../heldStills";
import { Board } from "../pictureBoard";

/** A clip's still, there at once when it was drawn ahead. */
export function ClipStill({
  url,
  place,
  onError,
}: {
  url: string;
  /** What the picture board calls the tile it is in. */
  place: string;
  onError: () => void;
}) {
  const board = useContext(Board);
  const box = useRef<HTMLSpanElement>(null);
  const failed = useEffectEvent(onError);
  useLayoutEffect(() => {
    const still = stillOf(url);
    const show = () => {
      board.set(place, still.canvas ? "loaded" : "failed");
      if (still.canvas) return box.current?.replaceChildren(still.canvas);
      forgetStill(url);
      failed();
    };
    let stop = () => {};
    if (still.canvas) show();
    else {
      board.set(place, "loading");
      stop = still.whenSettled(show);
    }
    return () => {
      stop();
      board.set(place, null);
    };
  }, [board, place, url]);
  return (
    <span
      ref={box}
      className="block size-full [&>canvas]:block [&>canvas]:size-full [&>canvas]:object-cover"
    />
  );
}
