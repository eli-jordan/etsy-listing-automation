import { useContext, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { forgetStill, stillOf, toShow } from "../heldStills";
import { Board } from "../pictureBoard";
import type { Pictures } from "../reviewRules";
import { RestingClip } from "./RestingClip";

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
  /** The address of a clip that has no still and may still play. */
  const [undrawn, setUndrawn] = useState<string | null>(null);
  const fail = () => {
    if (place !== null) board.set(place, "failed");
    forgetStill(url);
    setUndrawn(null);
    onError();
  };
  const failed = useEffectEvent(fail);
  useLayoutEffect(() => {
    const still = stillOf(url);
    const say = (state: Pictures | null) => place !== null && board.set(place, state);
    const show = () => {
      if (still.state === "failed") return failed();
      say("loaded");
      if (still.canvas) box.current?.replaceChildren(toShow(still.canvas));
      else setUndrawn(url);
    };
    let stop = () => {};
    if (still.state === "coming") {
      say("loading");
      stop = still.whenSettled(show);
    } else show();
    return () => {
      stop();
      say(null);
      setUndrawn(null);
    };
  }, [board, place, url]);
  if (undrawn === url)
    return <RestingClip url={url} loads={place !== null} fit={fit} onError={fail} />;
  return (
    <span
      ref={box}
      className={`block size-full [&>canvas]:block [&>canvas]:size-full ${fit === "cover" ? "[&>canvas]:object-cover" : "[&>canvas]:object-contain"}`}
    />
  );
}
