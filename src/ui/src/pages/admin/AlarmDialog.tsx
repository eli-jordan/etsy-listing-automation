import { WarningOctagonIcon } from "@phosphor-icons/react/dist/csr/WarningOctagon";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { type ReactNode, useRef } from "react";
import { SheetGrabber } from "../../phone/SheetGrabber";
import { useModalKeys } from "../../components/useModalKeys";

export const DIALOG_BODY = "p-4 text-md";
export const DIALOG_FACTS =
  "m-0 mb-4 pl-[18px] text-md leading-[1.55] text-danger-700 *:not-first:mt-[6px]";
/** On a phone the buttons stack full width, the main one on top. */
export const DIALOG_FOOT =
  "flex justify-end gap-2 px-4 pb-4 phone:flex-col-reverse phone:items-stretch";
export const DIALOG_BUTTON = "phone:min-h-[46px] phone:w-full phone:justify-center";

/** The caller moves focus in. On a phone it is a bottom sheet over the tab bar; held sideways,
 * it rises at a readable width in the middle. */
export function AlarmDialog({
  titleId,
  title,
  lede,
  onCancel,
  children,
}: {
  titleId: string;
  title: ReactNode;
  lede: ReactNode;
  onCancel: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  useModalKeys(dialog, onCancel);
  return (
    <div
      className="sa-scrim fixed inset-0 z-20 grid place-items-center bg-[rgb(46_43_37/0.45)] phone:z-70 phone:[place-items:end_stretch] phone-landscape:[place-items:end_center]"
      onClick={(e) => e.target === e.currentTarget && onCancel()}
    >
      <div
        ref={dialog}
        className="sa-modal phone:[&_.sheet-grabber]:m-0 w-[600px] overflow-hidden rounded-md bg-bg [box-shadow:0_24px_60px_rgb(40_30_20/0.3)] phone:max-h-[calc(100dvh-40px)] phone:w-full phone:max-w-full phone:overflow-y-auto phone:overscroll-contain phone:rounded-[18px_18px_0_0] phone:pb-[env(safe-area-inset-bottom,0px)] phone-landscape:max-h-[calc(100dvh-12px)] phone-landscape:w-[min(100%,600px)]"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <SheetGrabber sheetRef={dialog} onDismiss={onCancel} head={head} />
        <div
          ref={head}
          className="relative flex items-center gap-3 bg-danger pt-4 pr-6 pb-4 pl-4 text-bg"
        >
          <WarningOctagonIcon size={40} weight="fill" />
          <div>
            <h2 id={titleId} className="m-0 text-lg text-inherit">
              {title}
            </h2>
            <p className="m-0 mt-[2px] text-md opacity-90">{lede}</p>
          </div>
          <button
            type="button"
            className="absolute top-[10px] right-[10px] cursor-pointer p-[4px] text-inherit [background:none] [border:none]"
            aria-label="Cancel"
            onClick={onCancel}
          >
            <XIcon size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
