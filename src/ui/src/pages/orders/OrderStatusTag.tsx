import type { OrderTone } from "../../api/orders";

const TONE: Record<OrderTone, [label: string, dot: string]> = {
  accent: ["font-semibold text-accent-700", "bg-accent"],
  ok: ["font-semibold text-accent-2-800", "bg-accent-2"],
  warn: ["font-semibold text-warning-ink", "bg-warning"],
  error: ["font-semibold text-danger", "bg-danger"],
  neutral: ["font-medium text-neutral-700", "bg-neutral-500"],
  busy: [
    "font-medium text-neutral-700",
    "bg-accent-400 animate-[co-pulse_1.4s_ease-in-out_infinite] motion-reduce:animate-none",
  ],
};

/** `wrap` lets a table cell break the label over lines. */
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
  const [text, dot] = TONE[tone];
  return (
    <span
      className={`co-state inline-flex items-center gap-[6px] text-[12.5px] ${wrap ? "whitespace-normal" : "whitespace-nowrap"} ${text} ${className}`}
    >
      <span className={`h-[8px] w-[8px] rounded-[99px] ${dot}`} aria-hidden="true" />
      {label}
    </span>
  );
}
