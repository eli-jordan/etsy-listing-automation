import type { OrderTone } from "../../api/orders";

export function OrderStatusTag({ tone, label }: { tone: OrderTone; label: string }) {
  return (
    <span className={`co-state co-state--${tone}`}>
      <span className="co-state__dot" aria-hidden="true" />
      {label}
    </span>
  );
}
