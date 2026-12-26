import { type RefCallback, useCallback, useLayoutEffect, useRef } from "react";
import { MutedClip } from "../../../components/MutedClip";
import { prefersReducedMotion } from "../../../phone/motion";
import { letGo } from "../heldStills";
import { ClipStill } from "./ClipStill";
import type { Picture } from "./usePicture";

/** The video being looked at, playing over its still until its first frame is there. The page may
 * have one at a time: each keeps a connection for as long as it exists, so this one gives its own
 * back when it goes. */
export function PlayingClip({
  picture,
  watch,
  label,
  aside,
}: {
  picture: Picture;
  watch: RefCallback<HTMLVideoElement>;
  label: string;
  /** The page's arrows stand on it. */
  aside: boolean;
}) {
  const clip = useRef<HTMLVideoElement>(null);
  const ref = useCallback(
    (element: HTMLVideoElement) => {
      clip.current = element;
      return watch(element);
    },
    [watch],
  );
  useLayoutEffect(() => {
    const playing = clip.current;
    return () => {
      // React's strict mode cleans up once with the element still on the page.
      queueMicrotask(() => {
        if (playing && !playing.isConnected) letGo(playing);
      });
    };
  }, []);
  return (
    <span
      // Clicked, a video takes the arrow keys for itself.
      onPointerUp={() => clip.current?.blur()}
      className={`relative block size-full [&>video]:absolute [&>video]:inset-0 [&>video]:size-full [&>video]:object-contain ${aside ? "[&>video::-webkit-media-controls-panel]:pl-[84px]" : ""}`}
    >
      <ClipStill url={picture.src} place={null} fit="contain" onError={picture.onError} />
      <MutedClip
        src={picture.src}
        clipRef={ref}
        label={label}
        autoPlay={!prefersReducedMotion()}
        controls
        onError={picture.onError}
      />
    </span>
  );
}
