import type { ReactNode } from "react";
import { Spinner } from "./Spinner";

/** A status pill's colour: `ok` is the second accent, `danger` the loud one kept for what buyers
 * see out of date or a failure. */
export type PillTone = "accent" | "ok" | "neutral" | "warn" | "danger";

const TONE: Record<PillTone, string> = {
  accent: "tag tag-accent",
  ok: "tag tag-accent-2",
  neutral: "tag tag-neutral",
  warn: "tag tag-warn",
  danger: "tag tag-dirty",
};

/** The one status pill: a filled, rounded label in a tone, with a spinner before it while `busy`. */
export function Pill({
  tone,
  busy = false,
  className = "",
  children,
}: {
  tone: PillTone;
  busy?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={className === "" ? TONE[tone] : `${TONE[tone]} ${className}`}>
      {busy && <Spinner size={11} />}
      {children}
    </span>
  );
}
