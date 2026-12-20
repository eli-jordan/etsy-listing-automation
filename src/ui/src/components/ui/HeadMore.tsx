import { DotsThreeIcon } from "@phosphor-icons/react/dist/csr/DotsThree";
import {
  type MouseEvent,
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { PhoneSheet } from "../../phone/PhoneSheet";
import { type MenuAnchor, menuPlace } from "./menuPlace";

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
      <MoreSheet open={open} title={title} onClose={close}>
        {children}
      </MoreSheet>
    </>
  );
}

/** Every ⋯'s menu: a glass popover of actions (`ActionLink`s, or links and buttons that are
 * `btn-quiet`) that closes once one is picked. Every row reads left to right, its icon in a
 * column of its own and a destructive one in red.
 * With no `anchor` it hangs under the page's pinned ⋯ (`HeadMore`); with one, as a phone list
 * card's ⋯ or long press gives, it opens by that button or finger. `onClose` should be stable. */
export function MoreSheet({
  open,
  title,
  onClose,
  anchor = null,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  anchor?: MenuAnchor | null;
  children: ReactNode;
}) {
  const list = useRef<HTMLDivElement>(null);

  // The popover's box is PhoneSheet's, so it is placed through the list's parent once its size
  // is known; without an anchor the stylesheet places it (phone/shell.css, `.head-more-sheet`).
  useLayoutEffect(() => {
    const box = list.current?.parentElement;
    if (!box) return;
    if (!open || anchor === null) {
      box.style.removeProperty("margin");
      box.style.removeProperty("transform-origin");
      return;
    }
    const size = box.getBoundingClientRect();
    const screen = { width: window.innerWidth, height: window.innerHeight };
    const width = size.width || Math.min(280, screen.width - 24);
    const place = menuPlace(anchor, { width, height: size.height }, screen);
    box.style.margin = `${place.top}px ${place.right}px 0 0`;
    box.style.transformOrigin = place.above ? "95% 100%" : "95% 0";
  }, [open, anchor]);

  function picked(event: MouseEvent<HTMLDivElement>) {
    const target = event.target as Element;
    const action = target.closest(".btn-quiet");
    if (action !== null && !action.hasAttribute("disabled")) onClose();
  }

  return (
    <PhoneSheet open={open} title={title} onClose={onClose} className="head-more-sheet">
      <div
        ref={list}
        className="head-more__list flex flex-col [&_.btn-quiet]:m-0 [&_.btn-quiet]:flex [&_.btn-quiet]:w-full [&_.btn-quiet]:min-h-[48px] [&_.btn-quiet]:items-center [&_.btn-quiet]:justify-start [&_.btn-quiet]:gap-4 [&_.btn-quiet]:rounded-[20px] [&_.btn-quiet]:px-4 [&_.btn-quiet]:py-0 [&_.btn-quiet]:text-left [&_.btn-quiet]:text-base [&_.btn-quiet]:font-normal [&_.btn-quiet]:text-text [&_.btn-quiet]:no-underline [&_.btn-quiet]:active:bg-(--glass-fill-strong) [&_.btn-quiet.btn-quiet--danger]:text-danger-700 [&_.btn-quiet>svg]:size-[22px] [&_.btn-quiet>svg]:flex-none"
        role="group"
        aria-label="Actions"
        onClick={picked}
      >
        {children}
      </div>
    </PhoneSheet>
  );
}
