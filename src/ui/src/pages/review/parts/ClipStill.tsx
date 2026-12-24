import { useEffectEvent, useLayoutEffect, useRef } from "react";
import { clipOf, forgetClip } from "../heldClips";

/** A clip's still, in an element of its own that outlives this one. */
export function ClipStill({ url, onError }: { url: string; onError: () => void }) {
  const place = useRef<HTMLSpanElement>(null);
  const failed = useEffectEvent(onError);
  useLayoutEffect(() => {
    const clip = clipOf(url);
    const fail = () => {
      forgetClip(url);
      failed();
    };
    clip.addEventListener("error", fail);
    place.current?.append(clip);
    return () => {
      clip.removeEventListener("error", fail);
      clip.remove();
    };
  }, [url]);
  return (
    <span
      ref={place}
      className="block size-full [&>video]:block [&>video]:size-full [&>video]:object-cover"
    />
  );
}
