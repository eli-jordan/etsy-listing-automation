import { type Ref, useState } from "react";
import type { Picture } from "./usePicture";

const FITS = {
  cover: "[&>img]:object-cover",
  contain: "[&>img]:object-contain",
} as const;

/** An image at the size its place asks for, with a smaller picture of it under that until it has
 * come, so its place is never empty. */
export function GrowingPicture({
  picture,
  watch,
  alt,
  fit,
  standIn,
}: {
  picture: Picture;
  watch: Ref<HTMLImageElement>;
  alt: string;
  fit: keyof typeof FITS;
  /** The address of a smaller picture of the same image, which the page has already. */
  standIn?: string;
}) {
  const [come, setCome] = useState<string | null>(null);
  return (
    <span
      className={`relative isolate block size-full [&>img]:block [&>img]:size-full ${FITS[fit]}`}
    >
      <img
        key={picture.key}
        ref={watch}
        src={picture.src}
        alt={alt}
        draggable={false}
        decoding="sync"
        fetchPriority="high"
        onLoad={() => setCome(picture.key)}
        onError={picture.onError}
        className={picture.failed ? "invisible" : ""}
      />
      {standIn && come !== picture.key && !picture.failed && (
        <img
          src={standIn}
          alt=""
          draggable={false}
          decoding="sync"
          className="absolute inset-0 -z-1"
        />
      )}
    </span>
  );
}
