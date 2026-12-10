import type { ReactNode } from "react";
import { Dialog } from "../../../components/ui/Dialog";

/** A backup dialog: the caller's own heading names it, and `onDismiss` is null while work runs. */
export function BackupDialog({
  labelledBy,
  onDismiss,
  children,
}: {
  labelledBy: string;
  onDismiss: (() => void) | null;
  children: ReactNode;
}) {
  return (
    <Dialog
      labelledBy={labelledBy}
      onClose={onDismiss}
      className="bk-dialog phone:[&_.sheet-grabber]:mb-[calc(-1*var(--space-4))]"
    >
      {children}
    </Dialog>
  );
}
