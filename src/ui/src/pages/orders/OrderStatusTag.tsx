import type { OrderTone } from "../../api/orders";
import { Pill, type PillTone } from "../../components/ui/Pill";

/** An order's status as a filled pill, the way listing statuses look; `busy` is a neutral pill
 * with a spinner. */
const TONE: Record<OrderTone, PillTone> = {
  accent: "accent",
  ok: "ok",
  warn: "warn",
  error: "danger",
  neutral: "neutral",
  busy: "neutral",
};

/** `wrap` lets a table cell break the label over lines. `co-state` marks it for the tests. */
export function OrderStatusTag({
  tone,
  label,
  wrap = false,
  className = "",
}: {
  tone: OrderTone;
  label: string;
  wrap?: boolean;
  className?: string;
}) {
  return (
    <Pill
      tone={TONE[tone]}
      busy={tone === "busy"}
      className={`co-state font-semibold ${wrap ? "whitespace-normal" : "whitespace-nowrap"} ${className}`.trim()}
    >
      {label}
    </Pill>
  );
}
