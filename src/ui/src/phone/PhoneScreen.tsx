import { type ReactNode, useId, useRef } from "react";
import { useModal } from "../hooks/useModal";
import { createPortal } from "react-dom";
import { usePhoneModal } from "./usePhoneModal";

/**
 * For work that needs the whole screen, where a sheet would leave the picture half of it.
 * On `document.body`, so no swipe on the page under it (a hero or image pager, a `SwipeReveal`
 * row) reads a drag inside it.
 * `done={false}` drops Done for a form that closes with its own Save and Cancel. `back` goes
 * before the title and `actions` after it. A `routed` screen has an address of its own, so Back
 * leaves it through the router rather than a history entry of the screen's. `barClassName` and
 * `titleClassName` restyle the bar and its title (`PinnedScreen`).
 */
export function PhoneScreen({
  title,
  onClose,
  className,
  barClassName = "",
  titleClassName = "",
  done = true,
  back,
  actions,
  routed = false,
  children,
}: {
  title: string;
  onClose: () => void;
  className?: string;
  barClassName?: string;
  titleClassName?: string;
  done?: boolean;
  back?: ReactNode;
  actions?: ReactNode;
  routed?: boolean;
  children: ReactNode;
}) {
  const screen = useRef<HTMLDivElement>(null);
  const titleId = useId();
  usePhoneModal(screen, { onClose: routed ? null : onClose });

  useModal(screen, onClose);

  return createPortal(
    <div
      ref={screen}
      className={["phone-screen", className].filter(Boolean).join(" ")}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div className={`phone-screen__bar ${barClassName}`.trimEnd()}>
        {back}
        <h2 id={titleId} className={`phone-screen__title ${titleClassName}`.trimEnd()}>
          {title}
        </h2>
        {actions}
        {done && (
          <button type="button" className="phone-screen__done" onClick={onClose}>
            Done
          </button>
        )}
      </div>
      <div className="phone-screen__body">{children}</div>
    </div>,
    document.body,
  );
}
