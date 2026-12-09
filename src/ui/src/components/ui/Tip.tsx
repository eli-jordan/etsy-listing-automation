import type { ReactNode } from "react";

/** The one hover card: a small panel that explains what it hangs off. The caller places it and
 * shows it on hover and focus with `className`; `.tip` is only its look. */
export function Tip({
  id,
  className = "",
  children,
}: {
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={`tip ${className}`} {...(id === undefined ? {} : { id })} role="tooltip">
      {children}
    </span>
  );
}
