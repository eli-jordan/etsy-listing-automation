import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Menu, MenuItem } from "../../components/ui/Menu";
import { useMenuDismiss } from "../../hooks/useMenuDismiss";
import { pictureFor } from "../../media";
import { FULL_GALLERY } from "./mediaEdits";
import type { TemplateMediaEntry } from "../../types";

/**
 * The menu on a selected colour chip (interactions, *The gallery strip*): add another image in
 * that colour, or remove one. With several, Remove lists them and the row clicked goes.
 *
 * It floats in `document.body` at the chip's place: the template card and the template list
 * both clip, so a menu inside them would be cut off.
 */
export function ChipMenu({
  colour,
  images,
  anchor,
  full,
  onAdd,
  onRemove,
  onClose,
}: {
  colour: string;
  images: { entry: TemplateMediaEntry; index: number }[];
  /** The chip's box: the menu hangs from its bottom-left corner. */
  anchor: DOMRect;
  /** The gallery is at Etsy's image ceiling. */
  full: boolean;
  onAdd: () => void;
  onRemove: (index: number) => void;
  onClose: () => void;
}) {
  const [listing, setListing] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  useMenuDismiss(true, menu, onClose);
  useCloseOnScroll(onClose);
  const [only] = images;
  const several = images.length > 1;
  return createPortal(
    <div
      className="fixed z-[90] w-[270px] [&_svg]:size-[15px] [&_svg]:flex-none"
      style={{ top: anchor.bottom + 4, left: anchor.left }}
    >
      <Menu menuRef={menu}>
        <MenuItem onClick={onAdd} disabled={full} {...(full ? { title: FULL_GALLERY } : {})}>
          <PlusIcon weight="bold" aria-hidden="true" /> {`Add another ${colour} image`}
        </MenuItem>
        <MenuItem
          danger
          {...(several ? { expanded: listing } : {})}
          onClick={() => {
            if (several) setListing(!listing);
            else if (only) onRemove(only.index);
          }}
        >
          <TrashIcon aria-hidden="true" /> {several ? "Remove…" : "Remove"}
        </MenuItem>
        {listing && several && (
          <div
            className="mt-[2px] ml-2 flex flex-col gap-[2px] border-l-2 border-divider pl-2"
            role="group"
            aria-label={`Which ${colour} image to remove`}
          >
            <span className="px-[6px] py-[2px] text-2xs text-ink-soft">Which one?</span>
            {images.map(({ entry, index }) => (
              <MenuItem key={index} onClick={() => onRemove(index)}>
                <span className="flex items-center gap-[9px]">
                  <img className="gallery-thumb" src={pictureFor(entry, null, "tile")} alt="" />
                  <span className="min-w-0">
                    <span className="block text-sm">{describeEntry(entry)}</span>
                    <span className="block text-2xs text-ink-soft">Image {index + 1}</span>
                  </span>
                </span>
              </MenuItem>
            ))}
          </div>
        )}
      </Menu>
    </div>,
    document.body,
  );
}

/** How the Remove list tells two images of one colour apart. */
function describeEntry(entry: TemplateMediaEntry): string {
  const overlays = entry.overlays ?? [];
  const [only] = overlays;
  if (only === undefined) return "plain";
  if (overlays.length > 1) return `with ${overlays.length} Polaroids`;
  return `with Polaroid · ${only.corner.replace("-", " ")}`;
}

/** The menu is placed once, at the chip: a scroll would leave it behind. */
function useCloseOnScroll(onClose: () => void) {
  useEffect(() => {
    window.addEventListener("scroll", onClose, { capture: true });
    return () => window.removeEventListener("scroll", onClose, { capture: true });
  }, [onClose]);
}
