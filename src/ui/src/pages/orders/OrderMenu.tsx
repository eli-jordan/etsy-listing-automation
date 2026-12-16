import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { PackageIcon } from "@phosphor-icons/react/dist/csr/Package";
import { type KeyboardEvent, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { OrderRow } from "../../api/orders";
import { Menu, MenuItem, MenuLink } from "../../components/ui/Menu";
import { useMenuDismiss } from "../../hooks/useMenuDismiss";
import { useModal } from "../../hooks/useModal";
import { useIsPhone } from "../../phone/usePhone";
import { BrandIcon } from "./BrandIcon";
import { etsyOrderUrl } from "./links";
import { printifyOrderLink } from "./nextPress";

/** An order's menu, open where the seller right-clicked its row or held its card. */
export type OpenOrderMenu = { row: OrderRow; x: number; y: number };

const DESKTOP = { width: 220, height: 150 };
const PHONE = { width: 280, height: 112 };
const EDGE = 8;

/** The look of the order page's ⋯ popover (`HeadMore`). */
const GLASS =
  "more-menu glass rounded-[26px] p-[6px] gap-0 [border:0] [&_[role=menuitem]]:min-h-[48px] [&_[role=menuitem]]:gap-3 [&_[role=menuitem]]:rounded-[20px] [&_[role=menuitem]]:px-3 [&_[role=menuitem]]:py-0 [&_[role=menuitem]]:text-base [&_[role=menuitem]]:text-ink-muted [&_[role=menuitem]]:active:bg-(--glass-fill-strong) [&_svg]:size-[22px]";

/** Opens the order on Etsy or in Printify: their apps on a phone, new tabs on the desktop.
 * `onClose` should be stable. */
export function OrderMenu({ menu, onClose }: { menu: OpenOrderMenu; onClose: () => void }) {
  const { row, x, y } = menu;
  const box = useRef<HTMLDivElement>(null);
  const phone = useIsPhone();
  useMenuDismiss(true, box, onClose);
  useModal(box, onClose);
  useEffect(() => {
    const before = document.activeElement;
    // A finger needs no focus ring on the first row.
    (phone ? box.current : rows(box.current)[0])?.focus({ preventScroll: true });
    window.addEventListener("scroll", onClose);
    return () => {
      window.removeEventListener("scroll", onClose);
      if (before instanceof HTMLElement) before.focus({ preventScroll: true });
    };
  }, [onClose, phone]);
  const { width, height } = phone ? PHONE : DESKTOP;
  const left = Math.max(EDGE, Math.min(x, window.innerWidth - width - EDGE));
  const above = y + height > window.innerHeight - EDGE;
  const name = `${row.recipient?.buyer ?? row.buyer_first_name ?? "Order"} · #${row.receipt}`;

  return createPortal(
    // Under the menu, so the press that closes it doesn't also open the order it lands on.
    <div
      className="fixed inset-0 z-[100] touch-none"
      onContextMenu={(event) => event.preventDefault()}
    >
      <div
        ref={box}
        tabIndex={-1}
        className="fixed outline-none [&_[role=menuitem]]:items-center"
        style={{
          width,
          left,
          ...(above ? { bottom: Math.max(EDGE, window.innerHeight - y) } : { top: y }),
        }}
        onKeyDown={moveFocus}
      >
        <Menu
          className={phone ? GLASS : ""}
          label={name}
          origin={`${x - left}px ${above ? "100%" : "0"}`}
        >
          {!phone && <div className="truncate px-[8px] py-[5px] text-sm text-ink-soft">{name}</div>}
          <MenuLink href={etsyOrderUrl(row.receipt)} onClick={onClose}>
            {phone ? <ArrowSquareOutIcon aria-hidden="true" /> : <BrandIcon brand="etsy" />}
            Open on Etsy
          </MenuLink>
          <PrintifyItem row={row} phone={phone} onClose={onClose} />
        </Menu>
      </div>
    </div>,
    document.body,
  );
}

function PrintifyItem({
  row,
  phone,
  onClose,
}: {
  row: OrderRow;
  phone: boolean;
  onClose: () => void;
}) {
  const icon = phone ? <PackageIcon aria-hidden="true" /> : <BrandIcon brand="printify" />;
  if (!row.printify_url)
    return (
      <MenuItem disabled onClick={onClose}>
        {icon} Not in Printify yet
      </MenuItem>
    );
  const { href, newTab } = printifyOrderLink(row.printify_url, row.receipt, phone);
  return (
    <MenuLink href={href} newTab={newTab} onClick={onClose}>
      {icon} Open in Printify
    </MenuLink>
  );
}

const rows = (box: HTMLElement | null) => [
  ...(box?.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)") ?? []),
];

function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (!step) return;
  event.preventDefault();
  const items = rows(event.currentTarget);
  const at = items.indexOf(document.activeElement as HTMLElement);
  items[(at + step + items.length) % items.length]?.focus();
}
