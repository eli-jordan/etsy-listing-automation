import { createPortal } from "react-dom";
import { useState, type ReactNode } from "react";
import { Lightbox } from "./Lightbox";

/** An image that opens full size in the app's Lightbox: `children` is the image as the page
 * shows it, often a thumbnail, and `full` the file the Lightbox shows. */
export function ZoomImage({
  full,
  label,
  fill = false,
  children,
}: {
  full: string;
  label: string;
  /** Fills its box, for an image sized to its container. */
  fill?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [actualSize, setActualSize] = useState(false);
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
            items={[{ id: full, label, url: full }]}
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
