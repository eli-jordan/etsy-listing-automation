import type { MouseEventHandler, ReactNode } from "react";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";

/** The one chip: a small rounded value. With `onClick` it is a button, a toggle when `on` is
 * given (filled while on; `aria-pressed`, or `aria-checked` for `role="radio"`). With `onRemove`
 * it carries an x button named `removeLabel`. `className` is for layout and diff marks only. */
export function Chip({
  on,
  onClick,
  onRemove,
  removeLabel,
  role,
  disabled,
  title,
  ariaLabel,
  onMouseEnter,
  className = "",
  children,
}: {
  on?: boolean;
  onClick?: () => void;
  onRemove?: () => void;
  removeLabel?: string;
  role?: "radio";
  disabled?: boolean;
  title?: string;
  ariaLabel?: string;
  onMouseEnter?: MouseEventHandler<HTMLButtonElement>;
  className?: string;
  children: ReactNode;
}) {
  const classes = `chip${on ? " chip--on" : ""} ${className}`.trimEnd();
  if (onClick === undefined) {
    return (
      <span className={classes} title={title}>
        {children}
        {onRemove && (
          <button type="button" className="chip__x" aria-label={removeLabel} onClick={onRemove}>
            <XIcon weight="bold" aria-hidden="true" />
          </button>
        )}
      </span>
    );
  }
  return (
    <button
      type="button"
      className={classes}
      role={role}
      aria-pressed={role === undefined ? on : undefined}
      aria-checked={role === "radio" ? on : undefined}
      aria-label={ariaLabel}
      disabled={disabled}
      title={title}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
    >
      {children}
    </button>
  );
}
