import type { ImgHTMLAttributes } from "react";
import { useLayersShown } from "../hooks/useLayersShown";

/** A small decorative picture of a gallery mockup, without its layers when they can't be drawn. */
export function LayeredImage({
  src,
  ...rest
}: ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  return <img {...rest} src={useLayersShown(src).src} alt="" />;
}
