import { useMenuDismiss } from "../hooks/useMenuDismiss";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { useRef, useState } from "react";
import { etsyListingUrl, printifyProductUrl } from "./openOn";

const ITEM =
  "flex w-full cursor-pointer items-center gap-[9px] rounded-sm [border:none] [background:transparent] p-[7px_8px] text-left font-body text-[13px] font-semibold text-text no-underline hover:[background:color-mix(in_srgb,var(--color-accent)_10%,transparent)]";
const BADGE =
  "inline-flex h-[20px] w-[20px] flex-none items-center justify-center rounded-pill font-body text-[10.5px] font-bold text-[#fff]";

interface Props {
  etsyListingId: number | null | undefined;
  printifyProductId: string | null | undefined;
  variant?: "row" | "action";
}

export function OpenInMenu({ etsyListingId, printifyProductId, variant = "row" }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const action = variant === "action";

  useMenuDismiss(open, rootRef, setOpen);

  return (
    <div className="relative inline-block self-center" ref={rootRef}>
      {action ? (
        <button
          type="button"
          className="action-link"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
        >
          <ArrowSquareOutIcon aria-hidden="true" />
          Open in
          <CaretDownIcon className="action-link__caret" weight="bold" aria-hidden="true" />
        </button>
      ) : (
        <button
          type="button"
          className="inline-flex cursor-pointer items-center gap-[5px] rounded-sm border border-divider [background:var(--color-neutral-100)] p-[4px_9px] font-body text-[13px] font-semibold text-text hover:border-accent"
          title="Open in Etsy or Printify"
          aria-label="Open in Etsy or Printify"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
        >
          <span className="text-[9px] text-ink-55" aria-hidden="true">
            ▾
          </span>
        </button>
      )}
      {open && (
        <div className="absolute top-[calc(100%+6px)] right-auto left-0 z-[25] flex min-w-[175px] flex-col gap-[2px] rounded-md border border-divider bg-neutral-100 p-[5px] [box-shadow:var(--shadow-md)]">
          {etsyListingId !== null && etsyListingId !== undefined && (
            <a
              className={ITEM}
              href={etsyListingUrl(etsyListingId)}
              target="_blank"
              rel="noreferrer"
            >
              <span className={`${BADGE} bg-[#f1641e]`}>E</span>
              {action ? "Etsy" : "Open in Etsy"}
            </a>
          )}
          {printifyProductId !== null && printifyProductId !== undefined && (
            <a
              className={ITEM}
              href={printifyProductUrl(printifyProductId)}
              target="_blank"
              rel="noreferrer"
            >
              <span className={`${BADGE} bg-[#1a1a1a]`}>P</span>
              {action ? "Printify" : "Open in Printify"}
            </a>
          )}
        </div>
      )}
    </div>
  );
}
