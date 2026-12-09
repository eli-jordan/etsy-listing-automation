import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { type ReactNode, useEffect, useRef } from "react";
import { useModalKeys } from "./useModalKeys";

/** A tool over most of the screen, the page dimmed behind it: the order page's Design editor
 * and Mockup, and the Customisation tab's proof mockup. Escape, the backdrop, the close button
 * and Done all close it; changes inside save as they are made, unless a `footer` of the
 * caller's own commits them. */
export function WideDialog({
  title,
  meta,
  footer,
  onClose,
  children,
}: {
  title: string;
  /** A muted line beside the title, such as the order's facts. */
  meta?: ReactNode;
  /** The footer's buttons, in place of Done. */
  footer?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useModalKeys(dialog, onClose);
  useEffect(() => close.current?.focus(), []);
  return (
    <div className="fixed inset-0 z-20 grid place-items-center">
      <div className="modal-backdrop" onClick={onClose} />
      <div
        className="relative z-1 flex h-[calc(100%-48px)] w-[calc(100%-48px)] max-w-[1320px] animate-[wide-dialog-in_160ms_ease-out] flex-col overflow-hidden rounded-lg bg-bg [box-shadow:var(--shadow-lg)] motion-reduce:animate-none"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={dialog}
      >
        <div className="flex flex-none items-center gap-3 border-b border-b-divider px-4 py-3">
          <h2 className="m-0 text-[20px]">{title}</h2>
          {meta !== undefined && <span className="text-[12.5px] text-ink-60">{meta}</span>}
          <button
            type="button"
            className="ml-auto p-[4px] [border:0] text-[20px] leading-none text-inherit"
            aria-label="Close"
            onClick={onClose}
            ref={close}
          >
            <XIcon aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-4">{children}</div>
        <div className="flex flex-none justify-end gap-2 border-t border-t-divider px-4 py-2">
          {footer ?? (
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Done
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
