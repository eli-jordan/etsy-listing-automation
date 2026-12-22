import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { DesktopIcon } from "@phosphor-icons/react/dist/csr/Desktop";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import type { MouseEvent } from "react";
import type { EtsyHandOff } from "./etsyHandOff";
import { Steady } from "./Steady";

const ICON = {
  open: PaperPlaneTiltIcon,
  copy_and_open: ArrowSquareOutIcon,
  on_computer: DesktopIcon,
} as const;

/** The hand-off's button: a link to Etsy's app when it copies on the way, else a button.
 * `compact` is the Orders list's, which says it was pressed on the button itself; without
 * `icon` it shows none until then. */
export function EtsyHandOffButton({
  sending,
  className,
  disabled,
  compact = false,
  icon = true,
  title,
}: {
  sending: EtsyHandOff;
  className: string;
  disabled?: boolean;
  compact?: boolean;
  icon?: boolean;
  title?: string;
}) {
  const { handOff, pressed, press, others } = sending;
  const shown = compact && pressed;
  const before = icon ? ICON[handOff.how] : null;
  const Icon = shown ? CheckIcon : before;
  const label = shown ? handOff.done : handOff.label;
  const onClick = (event: MouseEvent) => {
    event.stopPropagation();
    press();
  };
  if (handOff.how === "copy_and_open" && handOff.url)
    return (
      <a
        className={className}
        href={handOff.url}
        target="_blank"
        rel="noreferrer"
        onClick={onClick}
      >
        {Icon && <Icon aria-hidden="true" />}
        {label}
      </a>
    );
  return (
    <button type="button" className={className} disabled={disabled} title={title} onClick={onClick}>
      {Icon && <Icon aria-hidden="true" />}
      <Steady text={label} others={others.map((other) => other.label)} />
    </button>
  );
}
