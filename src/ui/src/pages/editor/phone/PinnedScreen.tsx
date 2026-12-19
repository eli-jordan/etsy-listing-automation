import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import type { ReactNode } from "react";
import { BackLink } from "../../../components/ui/PageHead";
import { PhoneScreen } from "../../../phone/PhoneScreen";
import { BAR_TITLE, PIN_GLASS, ROUND_PIN } from "./PinnedActions";

/** Previous and next through a run of things, such as the gallery's images. */
export interface Steps {
  /** What one of them is called: "image" names the buttons "Previous image" and "Next image". */
  noun: string;
  at: number;
  count: number;
  onStep: (index: number) => void;
}

/**
 * A whole-screen page headed like a section's screen: the round glass Back pinned top left,
 * named "Back to" `back`, then the title in the section bar's type, then, given `steps`, round
 * glass ‹ › the size of the ⋯. Back closes the screen.
 */
export function PinnedScreen({
  title,
  back,
  onClose,
  routed = false,
  steps,
  children,
}: {
  title: string;
  back: string;
  onClose: () => void;
  /** Has an address of its own, so Back is the router's (`PhoneScreen`). */
  routed?: boolean;
  steps?: Steps;
  children: ReactNode;
}) {
  return (
    <PhoneScreen
      title={title}
      onClose={onClose}
      done={false}
      routed={routed}
      barClassName="gap-2 pt-(--phone-pin-top) pr-(--phone-pin-right) pb-2 pl-[calc(var(--phone-pin-left)+48px)]"
      titleClassName={BAR_TITLE}
      back={<BackLink pinned crumb={{ label: back, onClick: onClose }} />}
      actions={steps && <StepButtons {...steps} />}
    >
      {children}
    </PhoneScreen>
  );
}

function StepButtons({ noun, at, count, onStep }: Steps) {
  const round = `${ROUND_PIN} ${PIN_GLASS}`;
  return (
    <div className="flex flex-none gap-2">
      <button
        type="button"
        className={round}
        aria-label={`Previous ${noun}`}
        disabled={at === 0}
        onClick={() => onStep(at - 1)}
      >
        <CaretLeftIcon weight="bold" aria-hidden="true" />
      </button>
      <button
        type="button"
        className={round}
        aria-label={`Next ${noun}`}
        disabled={at === count - 1}
        onClick={() => onStep(at + 1)}
      >
        <CaretRightIcon weight="bold" aria-hidden="true" />
      </button>
    </div>
  );
}
