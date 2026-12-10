import { DotsThreeIcon } from "@phosphor-icons/react/dist/csr/DotsThree";
import { type MouseEvent, type ReactNode, useCallback, useState } from "react";
import { PhoneSheet } from "../../phone/PhoneSheet";

/** A phone page's ⋯: pinned top right over the page, its actions in a glass popover under it. */
export function HeadMore({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  function picked(event: MouseEvent<HTMLDivElement>) {
    const target = event.target as Element;
    const action = target.closest(".btn-quiet");
    if (action !== null && !action.hasAttribute("disabled")) setOpen(false);
  }

  return (
    <>
      <button
        type="button"
        className="head-more phone-pin phone-pin-right glass-clear glass-press inline-flex size-[40px] flex-none cursor-pointer items-center justify-center rounded-pill p-0 text-xl text-text [border:none]"
        aria-label="More actions"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <DotsThreeIcon weight="bold" aria-hidden="true" />
      </button>
      <PhoneSheet open={open} title={title} onClose={close} className="head-more-sheet">
        <div
          className="head-more__list flex flex-col [&_.action-link]:flex [&_.action-link]:w-full [&_.action-link]:min-h-[48px] [&_.action-link]:justify-start [&_.action-link]:gap-3 [&_.action-link]:rounded-[20px] [&_.action-link]:px-3 [&_.action-link]:py-0 [&_.action-link]:text-base [&_.action-link]:no-underline [&_.action-link]:active:bg-[color-mix(in_srgb,#fff_72%,transparent)] [&_.action-link_svg]:size-[22px]"
          role="group"
          aria-label="Actions"
          onClick={picked}
        >
          {children}
        </div>
      </PhoneSheet>
    </>
  );
}
