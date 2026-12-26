import { FlaskIcon } from "@phosphor-icons/react/dist/csr/Flask";
import { useCallback, useRef, useState } from "react";
import { useAppConfig } from "../api/appConfig";
import { useMenuDismiss } from "../hooks/useMenuDismiss";

/** On a buyer simulator's server, a glass beaker bubble whose flyout says this is a test copy and
 * links the fake Etsy inbox. A phone pins it top right, left of the page's ⋯ and search, or under
 * them where an order's arrows or the Orders page's tools are, with the flyout dropping down; a desktop
 * floats it bottom right with the flyout above. */
export function SimulatorBanner() {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useMenuDismiss(open, rootRef, close);
  if (!useAppConfig().simulator) return null;
  return (
    <div
      ref={rootRef}
      className="sim-bubble fixed right-3 bottom-3 z-[62] flex flex-col items-end gap-2 phone:top-(--phone-pin-top) phone:right-[calc(var(--phone-pin-right)+48px)] phone:bottom-auto phone:flex-col-reverse"
    >
      {open && (
        <div
          role="note"
          className="glass w-[min(300px,calc(100vw-24px))] origin-bottom-right phone:origin-top-right animate-[sim-flyout_160ms_ease-out] rounded-[22px] px-4 py-3 text-md text-accent-2-800"
        >
          <p className="m-0">
            <strong>Buyer simulator.</strong> This is a test copy of the workspace: Etsy and
            Printify are fake, design runs are real.
          </p>
          <a className="mt-2 inline-block font-semibold text-accent-2-800" href="/messages">
            Fake Etsy inbox
          </a>
        </div>
      )}
      <button
        type="button"
        aria-label="Buyer simulator"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
        className="glass-clear glass-press inline-flex size-[44px] items-center justify-center rounded-pill border-0 p-0 text-accent-2-800 phone:size-[40px]"
      >
        <FlaskIcon size={20} weight="bold" />
      </button>
    </div>
  );
}
