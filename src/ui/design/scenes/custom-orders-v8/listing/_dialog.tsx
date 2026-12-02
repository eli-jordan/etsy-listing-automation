// A plain dialog for the listing editor layouts (Add sample, proof mockup picker).
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import type { ReactNode } from "react";

export function Dialog({ label, wide = false, onClose, children }: { label: string; wide?: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <div className="ls-dialog-root">
      <div className="modal-backdrop" onClick={onClose} />
      <div className={wide ? "ls-dialog ls-dialog--wide" : "ls-dialog"} role="dialog" aria-label={label}>
        <button type="button" className="ls-dialog__close" aria-label="Close" onClick={onClose}>
          <XIcon aria-hidden="true" />
        </button>
        {children}
      </div>
    </div>
  );
}
