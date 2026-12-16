import { type ImgHTMLAttributes, useState } from "react";
import { withoutLayers } from "../hooks/useLayersShown";

/** A decorative picture of a gallery mockup, asked for once it is near the screen, and without its
 * layers when they can't be drawn. */
export function LayeredImage({
  src,
  ...rest
}: ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  const [refused, setRefused] = useState<string | null>(null);
  return (
    <img
      loading="lazy"
      {...rest}
      src={refused === src ? withoutLayers(src) : src}
      alt=""
      onError={() => setRefused(src)}
    />
  );
}
