/** A key that does what is written beside it, for the eyes only unless it is `read` out: it is no
 * part of a button's name. Faint while something covers the page, when it does nothing. */
export function Key({
  className = "",
  read = false,
  children,
}: {
  className?: string;
  read?: boolean;
  children: string;
}) {
  return (
    <kbd
      aria-hidden={!read}
      className={`inline-grid flex-none place-items-center rounded-[5px] [font:600_var(--text-xs)/1_var(--font-body)] [[data-covered]_&]:opacity-25 ${className || "min-w-[18px] bg-ink-8 px-[5px] py-[3px]"}`}
    >
      {children}
    </kbd>
  );
}
