import { useMenuDismiss } from "../hooks/useMenuDismiss";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { type ReactNode, useCallback, useRef, useState } from "react";
import { Menu, MenuLink } from "./ui/Menu";
import { etsyListingUrl, printifyProductUrl } from "./openOn";

const BADGE =
  "inline-flex h-[20px] w-[20px] flex-none items-center justify-center rounded-pill font-body text-2xs font-bold text-[#fff]";

interface Props {
  etsyListingId: number | null | undefined;
  printifyProductId: string | null | undefined;
  variant?: "row" | "action";
}

export function OpenInMenu({ etsyListingId, printifyProductId, variant = "row" }: Props) {
  const action = variant === "action";
  return (
    <OpenIn variant={variant}>
      {(close) => (
        <>
          {etsyListingId !== null && etsyListingId !== undefined && (
            <MenuLink href={etsyListingUrl(etsyListingId)} onClick={close}>
              <span className={`${BADGE} bg-[#f1641e]`}>E</span>
              {action ? "Etsy" : "Open in Etsy"}
            </MenuLink>
          )}
          {printifyProductId !== null && printifyProductId !== undefined && (
            <MenuLink href={printifyProductUrl(printifyProductId)} onClick={close}>
              <span className={`${BADGE} bg-[#1a1a1a]`}>P</span>
              {action ? "Printify" : "Open in Printify"}
            </MenuLink>
          )}
        </>
      )}
    </OpenIn>
  );
}

/** The **Open in** button (or a row's ▾) and its menu. `children` gets the menu's close; `side`
 * is the button's edge that the menu lines up with. */
export function OpenIn({
  variant = "action",
  side = "left",
  children,
}: {
  variant?: "row" | "action";
  side?: "left" | "right";
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const action = variant === "action";

  const close = useCallback(() => setOpen(false), []);
  useMenuDismiss(open, rootRef, close);

  return (
    <div className="relative inline-block self-center" ref={rootRef}>
      {action ? (
        <button
          type="button"
          className="btn-quiet"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
        >
          <ArrowSquareOutIcon aria-hidden="true" />
          Open in
          <CaretDownIcon className="btn-quiet__caret" weight="bold" aria-hidden="true" />
        </button>
      ) : (
        <button
          type="button"
          className="inline-flex cursor-pointer items-center gap-[5px] rounded-sm border border-divider [background:var(--color-neutral-100)] p-[4px_9px] font-body text-md font-semibold text-text hover:border-accent"
          title="Open in Etsy or Printify"
          aria-label="Open in Etsy or Printify"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
        >
          <span className="text-2xs text-ink-soft" aria-hidden="true">
            ▾
          </span>
        </button>
      )}
      {open && (
        <Menu
          className={`absolute top-[calc(100%+6px)] z-[25] ${side === "left" ? "left-0" : "right-0"}`}
        >
          {children(close)}
        </Menu>
      )}
    </div>
  );
}
