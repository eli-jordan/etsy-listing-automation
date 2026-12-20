import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { UploadSimpleIcon } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { useState } from "react";
import { listingDesignThumbnailUrl } from "../../api/listings";
import { Dialog } from "../../components/ui/Dialog";
import { KICKER } from "../../phone/GlassDetail";
import { PhoneSheet } from "../../phone/PhoneSheet";
import { useIsPhone } from "../../phone/usePhone";
import type { ListingDesignSummary } from "../../types";
import { EmptyState } from "../../components/ui/EmptyState";

interface Props {
  title: string;
  hint: string;
  cloth: string;
  current: string | null;
  library: readonly ListingDesignSummary[];
  onPick: (ref: string) => void;
  onClose: () => void;
  /** The phone sheet's Upload a PNG; none without it. */
  onUpload?: (file: File) => void;
  /** The colour `cloth` is, which the phone sheet names over its designs. */
  clothName?: string | null;
}

/** A design printed on a shirt's colour, without the shirt: what the phone's Design section
 * and design picker draw (spec R6). */
export function DesignTile({
  cloth,
  src,
  className,
}: {
  cloth: string;
  src: string | null;
  className: string;
}) {
  return (
    <span className={`design-tile ${className}`} style={{ background: cloth }}>
      {src !== null && <img src={src} alt="" loading="lazy" />}
    </span>
  );
}

export function ArtworkPicker({
  title,
  hint,
  cloth,
  current,
  library,
  onPick,
  onClose,
  onUpload,
  clothName = null,
}: Props) {
  const [query, setQuery] = useState("");
  const phone = useIsPhone();
  const matches = library.filter((d) => d.name.toLowerCase().includes(query.toLowerCase()));

  const search = (
    <div className="design-picker__search">
      <MagnifyingGlassIcon weight="bold" aria-hidden="true" />
      <input
        className="input"
        type="text"
        placeholder="Search your designs…"
        value={query}
        // A phone's keyboard would cover the list being chosen from.
        autoFocus={!phone}
        onChange={(event) => setQuery(event.target.value)}
      />
    </div>
  );
  const none = matches.length === 0 && <EmptyState>No designs match your search</EmptyState>;

  if (phone) {
    return (
      <PhoneSheet title={title} onClose={onClose}>
        <p className="hint m-0">{hint}</p>
        {search}
        {onUpload !== undefined && (
          <label className="btn btn-secondary justify-center gap-2">
            <UploadSimpleIcon weight="bold" aria-hidden="true" />
            Upload a PNG
            <input
              type="file"
              accept="image/png"
              hidden
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = "";
                if (file !== undefined) onUpload(file);
              }}
            />
          </label>
        )}
        <p className={`${KICKER} m-0`}>
          {clothName === null ? "Recent designs" : `Recent designs shown on ${clothName}`}
        </p>
        <div className="grid grid-cols-[repeat(3,minmax(0,1fr))] gap-2 pb-2">
          {matches.map((d) => {
            const on = current === d.file;
            return (
              <button
                key={d.file}
                type="button"
                aria-pressed={on}
                className="flex min-w-0 flex-col gap-1 p-0 text-left [border:none] [background:none] font-body text-ink"
                onClick={() => onPick(d.file)}
              >
                <DesignTile
                  cloth={cloth}
                  src={listingDesignThumbnailUrl(d.name)}
                  className={`aspect-square w-full rounded-[12px] ${on ? "[outline:2px_solid_var(--color-accent)] outline-offset-2" : ""}`}
                />
                <span className="line-clamp-2 text-xs">{d.name}</span>
              </button>
            );
          })}
        </div>
        {none}
      </PhoneSheet>
    );
  }

  return (
    <Dialog title={title} onClose={onClose} closeButton className="design-picker">
      <p className="design-picker__hint">{hint}</p>
      {search}
      <div className="overflow-y-auto flex flex-col gap-[4px] pr-[2px]">
        {matches.map((d) => {
          const on = current === d.file;
          return (
            <button
              key={d.file}
              type="button"
              className={
                on
                  ? "modal-design-row design-picker__row design-picker__row--on"
                  : "modal-design-row design-picker__row"
              }
              onClick={() => onPick(d.file)}
            >
              <span className="modal-design-row__thumb design-tile" style={{ background: cloth }}>
                <img src={listingDesignThumbnailUrl(d.name)} alt="" loading="lazy" />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-md font-semibold">{d.name}</span>
                <span className="block text-2xs [font-family:ui-monospace,_'Cascadia_Mono',_Menlo,_monospace] text-ink-soft">
                  {d.file}
                </span>
              </span>
              {on && (
                <span className="inline-flex items-center gap-[4px] text-xs font-bold text-accent-700">
                  <CheckIcon weight="bold" aria-hidden="true" /> Current
                </span>
              )}
            </button>
          );
        })}
        {none}
      </div>
    </Dialog>
  );
}
