import type { OrderStatus } from "../../api/orders";
import { statusTone } from "./orderText";

export function OrderStatusTag({ status, label }: { status: OrderStatus; label: string }) {
  return (
    <span className={`co-state co-state--${statusTone(status)}`}>
      <span className="co-state__dot" aria-hidden="true" />
      {label}
    </span>
  );
}
