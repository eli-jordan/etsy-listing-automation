import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { useCallback, useRef, useState } from "react";
import { ErrorText } from "../../components/ui/ErrorText";
import { useMenuDismiss } from "../../hooks/useMenuDismiss";
import { useModal } from "../../hooks/useModal";
import type { PreviewImage } from "./usePreviewImage";

/** The component editor's "Preview on: listing · image ▾". */
export function PreviewOn({ preview }: { preview: PreviewImage }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useMenuDismiss(open, root, close);
  useModal(root, close, open);
  const { listing, listings, images, entry, error } = preview;
  const image = images.find(({ id }) => id === entry);
  return (
    <div className="relative" ref={root}>
      <button
        type="button"
        className="btn btn-secondary btn-sm max-w-[460px] font-body font-normal"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(!open)}
      >
        <span className="text-ink-faint">Preview on:</span>
        <b className="truncate">
          {image ? `${listing} · ${image.label}` : listing || "No listings yet"}
        </b>
        <CaretDownIcon size={13} aria-hidden="true" />
      </button>
      {open && (
        <div
          className="menu absolute top-[calc(100%+6px)] right-0 z-40 max-h-[70vh] w-[330px] overflow-y-auto"
          role="dialog"
          aria-label="Preview on"
        >
          <select
            className="input mb-1 w-full"
            aria-label="Preview listing"
            value={listing}
            onChange={(event) => preview.look(event.target.value)}
          >
            {listings.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          {images.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className="menu__item flex items-center justify-between gap-2"
              aria-pressed={id === entry}
              onClick={() => {
                preview.choose(id);
                close();
              }}
            >
              {label}
              {id === entry && <CheckIcon aria-hidden="true" />}
            </button>
          ))}
          {images.length === 0 && <p className="hint p-2">This listing has no mockup images.</p>}
          {error && <ErrorText>{error}</ErrorText>}
        </div>
      )}
    </div>
  );
}
