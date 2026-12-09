import type { ReactNode } from "react";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { InfoIcon } from "@phosphor-icons/react/dist/csr/Info";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";

/** An alert's colour: `warn` asks the seller to act, `danger` says something failed or is
 * blocked, `ok` confirms, `info` explains what is happening. */
export type AlertTone = "warn" | "danger" | "ok" | "info";

const ICON = {
  warn: WarningIcon,
  danger: WarningCircleIcon,
  ok: CheckCircleIcon,
  info: InfoIcon,
} as const;

/** The one banner: a tinted, bordered box with its tone's icon before the message. `warn` and
 * `danger` are announced as alerts, `ok` and `info` as status, unless `role` says otherwise;
 * `none` is for an alert inside a live region of its own. */
export function Alert({
  tone,
  role,
  className = "",
  children,
}: {
  tone: AlertTone;
  role?: "alert" | "status" | "none";
  className?: string;
  children: ReactNode;
}) {
  const Icon = ICON[tone];
  const loud = tone === "warn" || tone === "danger";
  const announced = role ?? (loud ? "alert" : "status");
  return (
    <div
      className={`alert alert-${tone} ${className}`.trimEnd()}
      role={announced === "none" ? undefined : announced}
    >
      <Icon size={18} weight="fill" className="alert__icon" aria-hidden="true" />
      {children}
    </div>
  );
}
