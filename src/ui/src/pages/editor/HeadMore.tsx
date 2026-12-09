import { DotsThreeIcon } from "@phosphor-icons/react/dist/csr/DotsThree";
import { type MouseEvent, type ReactNode, useCallback, useState } from "react";
import { PhoneSheet } from "../../phone/PhoneSheet";

export function HeadMore({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  function picked(event: MouseEvent<HTMLDivElement>) {
    const target = event.target as Element;
    const action = target.closest(".action-link");
    if (action !== null && !action.hasAttribute("disabled")) setOpen(false);
  }

  return (
    <>
      <button
        type="button"
        className="head-more flex-none inline-flex items-center justify-center w-[40px] h-[40px] m-[-4px_-8px_-4px_0] p-0 [border:none] rounded-pill [background:transparent] text-text text-xl cursor-pointer active:[background:var(--color-neutral-200)] aria-expanded:[background:var(--color-neutral-200)]"
        aria-label="More actions"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <DotsThreeIcon weight="bold" aria-hidden="true" />
      </button>
      <PhoneSheet open={open} title={title} onClose={close} className="head-more-sheet">
        <div
          className="head-more__list flex flex-col [&_.action-link]:flex [&_.action-link]:justify-start [&_.action-link]:w-full [&_.action-link]:min-h-[50px] [&_.action-link]:gap-3 [&_.action-link]:py-0 [&_.action-link]:px-1 [&_.action-link]:border-b [&_.action-link]:border-b-divider [&_.action-link]:text-base [&_.action-link]:no-underline [&_.action-link_svg]:size-[22px]"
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
