import type { ReactNode, Ref } from "react";

/** The one dropdown menu panel. The caller places it (`absolute` and a side) with `className`
 * and dismisses it with `useMenuDismiss`. */
export function Menu({
  className = "",
  menuRef,
  children,
}: {
  className?: string;
  menuRef?: Ref<HTMLDivElement>;
  children: ReactNode;
}) {
  return (
    <div className={`menu ${className}`} ref={menuRef} role="menu">
      {children}
    </div>
  );
}

/** A menu row that does something; `danger` for a destructive one, set off below the rest.
 * `title` says why a `disabled` row can't be used; `expanded` marks a row that opens a list. */
export function MenuItem({
  onClick,
  danger = false,
  disabled,
  title,
  expanded,
  className = "",
  children,
}: {
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  title?: string;
  expanded?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      className={`${danger ? "menu__item menu__item--danger" : "menu__item"} ${className}`.trimEnd()}
      disabled={disabled}
      title={title}
      aria-expanded={expanded}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** A menu row that opens a page in a new tab. */
export function MenuLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="menu__item" role="menuitem" href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}
