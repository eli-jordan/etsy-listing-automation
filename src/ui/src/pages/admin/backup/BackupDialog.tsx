import { type ReactNode, useRef } from "react";
import { SheetGrabber } from "../../../phone/SheetGrabber";

/** On a phone, a bottom sheet over the tab bar; held sideways, it rises at a readable width in the
 * middle. bk-dialog carries its slide-in (phone/admin.css). */
export function BackupDialog({
  labelledBy,
  onDismiss,
  children,
}: {
  labelledBy: string;
  onDismiss: (() => void) | null;
  children: ReactNode;
}) {
  const sheet = useRef<HTMLDivElement>(null);
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-[color-mix(in_srgb,var(--color-text)_32%,transparent)] phone:z-70 phone:[place-items:end_stretch] phone-landscape:[place-items:end_center]">
      <div
        ref={sheet}
        className="bk-dialog phone:[&>:first-child:not(.sheet-grabber)]:mt-4 phone:[&_.sheet-grabber]:mb-[calc(-1*var(--space-4))] grid max-h-[calc(100dvh-32px)] w-[560px] max-w-[calc(100vw-32px)] grid-cols-[minmax(0,1fr)] gap-4 overflow-y-auto rounded-md bg-bg p-6 [box-shadow:0_18px_48px_color-mix(in_srgb,var(--color-text)_24%,transparent)] phone:max-h-[calc(100dvh-40px)] phone:w-full phone:max-w-full phone:overscroll-contain phone:rounded-[18px_18px_0_0] phone:px-4 phone:pt-0 phone:pb-[calc(var(--space-4)+env(safe-area-inset-bottom,0px))] phone-landscape:max-h-[calc(100dvh-12px)] phone-landscape:w-[min(100%,600px)]"
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
      >
        <SheetGrabber sheetRef={sheet} onDismiss={onDismiss} />
        {children}
      </div>
    </div>
  );
}
