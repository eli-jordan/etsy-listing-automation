import { useNavigate } from "react-router-dom";
import type { OrderCount } from "./listingKinds";

/** interactions, *Listings page*: the Custom tag and the orders link. */

export function CustomTag() {
  return <span className="tag tag-accent ml-1">Custom</span>;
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
      className={`btn btn-ghost text-md font-semibold text-accent-700 ${className}`}
      aria-label={needs === null ? orders : `${orders} · ${needs}`}
      onClick={() => navigate(`/orders?${new URLSearchParams({ listing }).toString()}`)}
    >
      {orders}
      {needs !== null && (
        <span className="rounded-pill bg-accent px-[7px] font-body text-xs leading-[18px] font-bold text-bg">
          {needs}
        </span>
      )}
    </button>
  );
}
