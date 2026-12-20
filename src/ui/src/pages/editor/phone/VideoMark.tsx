import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";

/** The dark ▶ that says a still stands for a video: a tile on the Listing images row's strip, or
 * a round badge on an images-list row's picture. `className` gives its size, shape and place. */
export function VideoMark({ className }: { className: string }) {
  return (
    <span
      className={`video-mark grid place-items-center bg-neutral-800 text-bg ${className}`}
      aria-hidden="true"
    >
      <PlayIcon weight="fill" />
    </span>
  );
}
