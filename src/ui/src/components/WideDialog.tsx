import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { type ReactNode, useEffect, useRef } from "react";
import { useModal } from "../hooks/useModal";

/** A tool over most of the screen, the page dimmed behind it: the order page's Design editor
 * and Mockup, and the Customisation tab's proof mockup. Escape, the backdrop, the close button
 * and Done all close it; changes inside save as they are made, unless a `footer` of the
 * caller's own commits them. The image editor fills it edge to edge (`flush`), with no
 * footer, and can take the whole window (`full`). */
export function WideDialog({
  crumb,
  title,
  label = title,
  meta,
  aside,
  footer,
  full = false,
  flush = false,
  className = "",
  onClose,
  onEscape = onClose,
  children,
}: {
  /** A quiet word before the title. */
  crumb?: string;
  title: string;
  /** The dialog's accessible name, when the title is the thing's own name. */
  label?: string;
  /** A muted line beside the title, such as the order's facts. */
  meta?: ReactNode;
  /** The head's controls at its right, before Close. */
  aside?: ReactNode;
  /** The footer's buttons, in place of Done; `null` for no footer. */
  footer?: ReactNode;
  full?: boolean;
  /** The body without padding, for a canvas. */
  flush?: boolean;
  className?: string;
  onClose: () => void;
  /** What Escape does, when it isn't closing (the image editor first deselects). */
  onEscape?: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useModal(dialog, onEscape);
  // Over a canvas Space pans, which on Close would close it.
  const first = flush ? dialog : close;
  useEffect(() => first.current?.focus(), [first]);
  const size = full
    ? "h-full w-full rounded-none"
    : "h-[calc(100%-48px)] w-[calc(100%-48px)] max-w-[1320px] rounded-lg";
  return (
    <div className="fixed inset-0 z-20 grid place-items-center">
      <div className="modal-backdrop" onClick={onClose} />
      <div
        className={`relative z-1 flex outline-none ${size} animate-[wide-dialog-in_160ms_ease-out] flex-col overflow-hidden bg-bg [box-shadow:var(--shadow-lg)] motion-reduce:animate-none ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        ref={dialog}
      >
        <div className="flex flex-none items-center gap-3 border-b border-b-divider px-4 py-3">
          {crumb !== undefined && (
            <span className="-mr-1 text-sm font-semibold text-ink-soft">{crumb}</span>
          )}
          <h2 className="m-0 max-w-[45%] min-w-16 truncate text-lg">{title}</h2>
          {meta !== undefined && <span className="contents text-sm text-ink-soft">{meta}</span>}
          {aside !== undefined && (
            <div className="ml-auto flex flex-none items-center gap-3">{aside}</div>
          )}
          <button
            type="button"
            className={aside === undefined ? "btn-icon ml-auto" : "btn-icon"}
            aria-label="Close"
            onClick={onClose}
            ref={close}
          >
            <XIcon aria-hidden="true" />
          </button>
        </div>
        <div
          className={
            flush ? "relative min-h-0 flex-1 overflow-hidden" : "min-h-0 flex-1 overflow-auto p-4"
          }
        >
          {children}
        </div>
        {footer !== null && (
          <div className="flex flex-none justify-end gap-2 border-t border-t-divider px-4 py-2">
            {footer ?? (
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                Done
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
