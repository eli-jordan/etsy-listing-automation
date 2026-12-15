import type { ComponentProps } from "react";

/** An icon alone as a button; `label` is what it is called. */
export function IconButton({
  label,
  className = "",
  ...button
}: ComponentProps<"button"> & { label: string }) {
  return (
    <button type="button" className={`btn-icon ${className}`} aria-label={label} {...button} />
  );
}
