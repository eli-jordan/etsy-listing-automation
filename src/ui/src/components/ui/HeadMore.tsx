import { DotsThreeIcon } from "@phosphor-icons/react/dist/csr/DotsThree";
import { type MouseEvent, type ReactNode, useCallback, useState } from "react";
import { PhoneSheet } from "../../phone/PhoneSheet";

/** A round clear glass button pinned top right over a phone page. */
export const PIN_BUTTON =
  "phone-pin phone-pin-right glass-clear glass-press inline-flex size-[40px] items-center justify-center rounded-pill p-0 text-text [border:none]";

/** A phone page's ⋯: pinned top right over the page, its actions in a glass popover under it. */
export function HeadMore({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  return (
    <>
      <button
        type="button"
        className={`head-more ${PIN_BUTTON} flex-none cursor-pointer text-xl`}
        aria-label="More actions"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <DotsThreeIcon weight="bold" aria-hidden="true" />
      </button>
      <MoreSheet open={open} title={title} onClose={close} pinned>
        {children}
      </MoreSheet>
    </>
  );
}

/** ⋯'s sheet of actions (`ActionLink`s), which closes once one is picked. `pinned`, it is
 * `HeadMore`'s glass popover under the pinned ⋯; otherwise, as for a phone list card's ⋯, a
 * sheet up from the bottom under its title. `onClose` should be stable. */
export function MoreSheet({
  open,
  title,
  onClose,
  pinned = false,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  pinned?: boolean;
  children: ReactNode;
}) {
  function picked(event: MouseEvent<HTMLDivElement>) {
    const target = event.target as Element;
    const action = target.closest(".btn-quiet");
    if (action !== null && !action.hasAttribute("disabled")) onClose();
  }

  return (
    <PhoneSheet
      open={open}
      title={title}
      onClose={onClose}
      {...(pinned ? { className: "head-more-sheet" } : {})}
    >
      <div
        className="head-more__list flex flex-col [&_.action-link]:flex [&_.action-link]:w-full [&_.action-link]:min-h-[48px] [&_.action-link]:justify-start [&_.action-link]:gap-3 [&_.action-link]:rounded-[20px] [&_.action-link]:px-3 [&_.action-link]:py-0 [&_.action-link]:text-base [&_.action-link]:no-underline [&_.action-link]:active:bg-(--glass-fill-strong) [&_.action-link_svg]:size-[22px]"
        role="group"
        aria-label="Actions"
        onClick={picked}
      >
        {children}
      </div>
    </PhoneSheet>
  );
}
