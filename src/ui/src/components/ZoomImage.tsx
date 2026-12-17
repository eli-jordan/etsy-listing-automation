import { createPortal } from "react-dom";
import { useState, type ReactNode } from "react";
import { Lightbox } from "./Lightbox";

/** An image that opens full size in the app's Lightbox: `children` is the image as the page
 * shows it, often a thumbnail; `preview` (when given) is the lighter fit-to-screen WebP and
 * `full` the untouched file for 1:1 inspection. */
export function ZoomImage({
  full,
  preview,
  placeholder,
  label,
  fill = false,
  children,
}: {
  full: string;
  /** Fit-to-screen preview URL; defaults to `full`. */
  preview?: string;
  /** Already-cached thumbnail URL painted while `preview` decodes. */
  placeholder?: string;
  label: string;
  /** Fills its box, for an image sized to its container. */
  fill?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [actualSize, setActualSize] = useState(false);
  const item = {
    id: full,
    label,
    url: preview ?? full,
    fullUrl: full,
    ...(placeholder === undefined ? {} : { placeholderUrl: placeholder }),
  };
  return (
    <>
      <button
        type="button"
        className={`block flex-none cursor-zoom-in p-0 [border:0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&:hover_img]:brightness-[0.94] ${fill ? "size-full" : ""}`}
        aria-label={`View ${label} full size`}
        title={`View ${label} full size`}
        onClick={() => setOpen(true)}
      >
        {children}
      </button>
      {open &&
        createPortal(
          <Lightbox
            items={[item]}
            index={0}
            actualSize={actualSize}
            onActualSizeChange={setActualSize}
            onIndexChange={() => undefined}
            onClose={() => setOpen(false)}
          />,
          document.body,
        )}
    </>
  );
}
