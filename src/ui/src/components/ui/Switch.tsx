import type { ReactNode } from "react";

/** The one on/off switch: a `<button role="switch">` with a sliding knob. `children` is a visible
 * label inside the button; without it, `label` or `labelledBy` names it. `unavailable` keeps it
 * clickable (so the click can explain why) but marks it disabled to assistive tech. */
export function Switch({
  checked,
  onChange,
  label,
  labelledBy,
  id,
  disabled = false,
  unavailable = false,
  className = "",
  children,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  labelledBy?: string;
  id?: string;
  disabled?: boolean;
  unavailable?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      role="switch"
      id={id}
      aria-checked={checked}
      aria-label={children === undefined ? label : undefined}
      aria-labelledby={labelledBy}
      aria-disabled={unavailable || undefined}
      disabled={disabled}
      className={`switch ${className}`.trimEnd()}
      onClick={() => onChange(!checked)}
    >
      <span className="switch__track" aria-hidden="true">
        <span className="switch__knob" />
      </span>
      {children}
    </button>
  );
}
