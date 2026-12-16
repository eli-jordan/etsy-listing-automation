import type { ReactNode, Ref } from "react";

/** The one dropdown menu panel. The caller places it (`absolute` and a side) with `className`
 * and dismisses it with `useMenuDismiss`. `label` names it to a screen reader, and `origin` is the
 * point it grows from where its class animates it. */
export function Menu({
  className = "",
  menuRef,
  label,
  origin,
  children,
}: {
  className?: string;
  menuRef?: Ref<HTMLDivElement>;
  label?: string;
  origin?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={`menu ${className}`}
      ref={menuRef}
      role="menu"
      aria-label={label}
      style={origin ? { transformOrigin: origin } : undefined}
    >
      {children}
    </div>
  );
}

/** A menu row that does something; `danger` for a destructive one, set off below the rest. */
export function MenuItem({
  onClick,
  danger = false,
  disabled = false,
  children,
}: {
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      className={danger ? "menu__item menu__item--danger" : "menu__item"}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** A menu row that opens a page, in a new tab unless `newTab` is false, as for an app's own URL
 * scheme. */
export function MenuLink({
  href,
  newTab = true,
  onClick,
  children,
}: {
  href: string;
  newTab?: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <a
      className="menu__item"
      role="menuitem"
      href={href}
      target={newTab ? "_blank" : undefined}
      rel="noreferrer"
      onClick={onClick}
    >
      {children}
    </a>
  );
}
