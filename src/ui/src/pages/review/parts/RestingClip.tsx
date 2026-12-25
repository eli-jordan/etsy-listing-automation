import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { useLayoutEffect, useRef } from "react";
import { rest } from "../heldStills";

/** A clip the browser gives no still of: the clip itself, at rest over a sign that it is one, which is
 * what is seen until the browser shows a frame. */
export function RestingClip({
  url,
  loads,
  fit,
  onError,
}: {
  url: string;
  /** It is what the seller looks at here. Elsewhere the sign does. */
  loads: boolean;
  fit: "cover" | "contain";
  onError: () => void;
}) {
  const clip = useRef<HTMLVideoElement>(null);
  useLayoutEffect(() => (clip.current ? rest(clip.current, url) : undefined), [url]);
  return (
    <span className="relative grid size-full place-items-center text-[28px] text-ink-muted">
      <PlayIcon weight="fill" aria-hidden="true" />
      {loads && (
        <video
          ref={clip}
          preload="metadata"
          muted
          playsInline
          aria-hidden="true"
          onError={onError}
          className={`absolute inset-0 block size-full ${fit === "cover" ? "object-cover" : "object-contain"}`}
        />
      )}
    </span>
  );
}
