import { useNavigate } from "react-router-dom";
import { KIND_LABELS, KINDS, type Kind, type OrderCount } from "./listingKinds";

/** interactions, *Listings page*: the Custom tag, the orders link and the Kind filter. */

export function CustomTag() {
  return <span className="tag tag-accent ml-1">Custom</span>;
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
    <div className="seg self-start" role="radiogroup" aria-label="Kind">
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

/** "4 orders · 2 need you", opening Custom orders on that listing; `className` fits it to the
 * table cell or the phone row it sits in. */
export function OrdersLink({
  listing,
  count,
  className,
}: {
  listing: string;
  count: OrderCount | undefined;
  className: string;
}) {
  const navigate = useNavigate();
  if (count === undefined || count.open === 0) return null;
  const orders = `${count.open} ${count.open === 1 ? "order" : "orders"}`;
  const needs = count.needsYou > 0 ? `${count.needsYou} need you` : null;
  return (
    <button
      type="button"
      className={`btn btn-ghost text-[13px] font-semibold text-accent-700 ${className}`}
      aria-label={needs === null ? orders : `${orders} · ${needs}`}
      onClick={() => navigate(`/orders?${new URLSearchParams({ listing }).toString()}`)}
    >
      {orders}
      {needs !== null && (
        <span className="rounded-pill bg-accent px-[7px] font-body text-[11px] leading-[18px] font-bold text-bg">
          {needs}
        </span>
      )}
    </button>
  );
}
