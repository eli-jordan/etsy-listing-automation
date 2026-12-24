import type { Ref } from "react";
import { POSTER_TIME } from "../hooks/useHoverPlay";

/**
 * A muted clip resting half a second in, played by whatever holds it
 * (`useHoverPlay`). The `#t=` media fragment draws the rest frame, so no poster
 * is fetched. With `autoPlay` it plays by itself while it is on screen.
 */

interface Props {
  src: string;
  clipRef?: Ref<HTMLVideoElement>;
  label?: string;
  onDuration?: (seconds: number) => void;
  autoPlay?: boolean;
  controls?: boolean;
  onError?: () => void;
}

export function MutedClip({ src, clipRef, label, onDuration, ...how }: Props) {
  return (
    <video
      ref={clipRef}
      src={`${src}#t=${POSTER_TIME}`}
      aria-label={label}
      preload="metadata"
      muted
      loop
      playsInline
      {...how}
      onLoadedMetadata={
        onDuration === undefined ? undefined : (event) => onDuration(event.currentTarget.duration)
      }
    />
  );
}
