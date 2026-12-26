import { type Ref, useLayoutEffect, useRef, useState } from "react";
import type { ReviewImage } from "../../../api/batches";
import { type Fit, type Near, needsLarger, roomOf, zoomTo } from "../printZoom";
import { useSharper } from "../useSharper";
import type { Picture } from "./usePicture";

const FITS: Record<Fit, string> = {
  cover: "[&>img]:object-cover",
  contain: "[&>img]:object-contain",
  own: "[&>img]:object-contain",
};
const OVER = "absolute inset-0";

const shapeOf = (picture: HTMLImageElement | undefined) =>
  picture && picture.naturalHeight > 0 ? picture.naturalWidth / picture.naturalHeight : null;

/** An image at the size its place asks for, with a smaller picture of it under that until it has
 * come and a larger one over it once it is drawn larger than its pixels. So its place is never
 * empty. */
export function GrowingPicture({
  picture,
  watch,
  alt,
  fit,
  urgent = false,
  standIn,
  print,
  near = "close",
  larger,
  onShape,
}: {
  picture: Picture;
  watch: Ref<HTMLImageElement>;
  alt: string;
  fit: Fit;
  /** It is the one being looked at. */
  urgent?: boolean;
  /** The address of a smaller picture of the same image, which the page has already. */
  standIn?: string;
  /** Brings this to the middle; `null` shows the whole image. */
  print: ReviewImage["print"];
  near?: Near;
  /** The address of the next size, the size `picture` has, and the longer side of the place in CSS
   * pixels. */
  larger: { url: string; from: "tile" | "editor"; side: number } | null;
  /** Is told its width over its height. */
  onShape?: (shape: number) => void;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const [come, setCome] = useState<string | null>(null);
  const [shape, setShape] = useState(1);
  // A picture the page has already is measured before the first frame it is in.
  const measure = () => {
    const pictures = [...(box.current?.querySelectorAll("img") ?? [])];
    const found = shapeOf(pictures.find((each) => shapeOf(each) !== null));
    if (found === null) return;
    setShape(found);
    onShape?.(found);
  };
  useLayoutEffect(measure, [picture.key, onShape]);

  const room = roomOf(shape, fit);
  const zoom = print && zoomTo(print, room, near);
  const longest = Math.max(room.across, room.down) * (zoom?.scale ?? 1);
  const isWhole = !picture.failed && !picture.plain;
  const wants = larger && isWhole && needsLarger(larger.from, larger.side * longest);
  const sharper = useSharper(wants ? larger.url : null);
  return (
    <span
      ref={box}
      style={
        zoom ? { transform: `translate(${zoom.x}%, ${zoom.y}%) scale(${zoom.scale})` } : undefined
      }
      className={`relative isolate block size-full [transition:transform_0.18s_ease-out] motion-reduce:[transition:none] [&>img]:block [&>img]:size-full ${FITS[fit]}`}
    >
      <img
        key={picture.key}
        ref={watch}
        src={picture.src}
        alt={alt}
        draggable={false}
        decoding="sync"
        fetchPriority={urgent ? "high" : undefined}
        onLoad={() => {
          setCome(picture.key);
          measure();
        }}
        onError={picture.onError}
        className={picture.failed ? "invisible" : ""}
      />
      {standIn && come !== picture.key && !picture.failed && (
        <img
          src={standIn}
          alt=""
          draggable={false}
          decoding="sync"
          onLoad={measure}
          className={`${OVER} -z-1`}
        />
      )}
      {sharper && <img src={sharper} alt="" draggable={false} decoding="sync" className={OVER} />}
    </span>
  );
}
