import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { ImageIcon } from "@phosphor-icons/react/dist/csr/Image";
import { UserFocusIcon } from "@phosphor-icons/react/dist/csr/UserFocus";
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMenuDismiss } from "../../hooks/useMenuDismiss";
import { KIND_LABELS, KINDS, type Kind, type OrderCount } from "./listingKinds";
import "./customListings.css";

/** interactions, *Listings page*: the Custom tag, the orders link, the Kind filter and the
 * New listing menu. */

export function CustomTag() {
  return <span className="tag tag-accent cls-kind">Custom</span>;
}

export function KindFilter({ value, onChange }: { value: Kind; onChange: (kind: Kind) => void }) {
  return (
    <label className="toolbar__filter">
      <span className="toolbar__filter-label">Kind</span>
      <select
        className="input"
        value={value}
        onChange={(event) => onChange(event.target.value as Kind)}
      >
        {KINDS.map((k) => (
          <option key={k} value={k}>
            {KIND_LABELS[k]}
          </option>
        ))}
      </select>
    </label>
  );
}

const PHONE_KIND_LABELS: Record<Kind, string> = { all: "All", stock: "Stock", custom: "Custom" };

/** The phone's Kind filter: an All · Stock · Custom switch above the status chips. */
export function PhoneKindSwitch({
  value,
  onChange,
}: {
  value: Kind;
  onChange: (kind: Kind) => void;
}) {
  return (
    <div className="seg cls-kind-switch" role="radiogroup" aria-label="Kind">
      {KINDS.map((k) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={value === k}
          className={value === k ? "seg-opt seg-opt--on" : "seg-opt"}
          onClick={() => onChange(k)}
        >
          {PHONE_KIND_LABELS[k]}
        </button>
      ))}
    </div>
  );
}

/** "4 orders · 2 need you", opening Custom orders on that listing. */
export function OrdersLink({ listing, count }: { listing: string; count: OrderCount | undefined }) {
  const navigate = useNavigate();
  if (count === undefined || count.open === 0) return null;
  const orders = `${count.open} ${count.open === 1 ? "order" : "orders"}`;
  const needs = count.needsYou > 0 ? `${count.needsYou} need you` : null;
  return (
    <button
      type="button"
      className="btn btn-ghost cls-orders"
      aria-label={needs === null ? orders : `${orders} · ${needs}`}
      onClick={() => navigate(`/orders?${new URLSearchParams({ listing }).toString()}`)}
    >
      {orders}
      {needs !== null && <span className="cls-orders__needs">{needs}</span>}
    </button>
  );
}

/** **+ New listing ▾**: a stock listing from a finished design, or a custom design listing. */
export function NewListingMenu() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  useMenuDismiss(open, root, setOpen);
  return (
    <div className="row-menu" ref={root}>
      <button
        type="button"
        className="btn btn-primary cls-new__trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        + New listing
        <CaretDownIcon weight="bold" size={12} aria-hidden="true" />
      </button>
      {open && (
        <div className="row-menu__panel cls-new" role="menu">
          <button
            type="button"
            role="menuitem"
            className="row-menu__item"
            onClick={() => navigate("/listings/new")}
          >
            <ImageIcon size={18} aria-hidden="true" />
            <span>
              Stock listing
              <small>From a finished design file</small>
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="row-menu__item"
            onClick={() => navigate("/listings/new?kind=custom")}
          >
            <UserFocusIcon size={18} aria-hidden="true" />
            <span>
              Custom design listing
              <small>Buyer sends a photo, you send a proof</small>
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
