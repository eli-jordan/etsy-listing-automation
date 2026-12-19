import type { ReactNode } from "react";
import { HeadMore } from "../../../components/ui/HeadMore";
import { BackLink } from "../../../components/ui/PageHead";
import { PhoneScreen } from "../../../phone/PhoneScreen";
import { BAR_TITLE } from "./PinnedActions";

/**
 * A whole-screen page headed like a section's screen: the round glass Back pinned top left,
 * named "Back to" `back`, then the title in the section bar's type, then, given `more`, the ⋯
 * pinned top right, its actions in the section screens' popover (`HeadMore`, titled
 * `moreTitle`). Back closes the screen.
 */
export function PinnedScreen({
  title,
  back,
  onClose,
  routed = false,
  more,
  moreTitle = title,
  children,
}: {
  title: string;
  back: string;
  onClose: () => void;
  /** Has an address of its own, so Back is the router's (`PhoneScreen`). */
  routed?: boolean;
  more?: ReactNode;
  moreTitle?: string;
  children: ReactNode;
}) {
  const right =
    more === undefined ? "pr-(--phone-pin-right)" : "pr-[calc(var(--phone-pin-right)+48px)]";
  return (
    <PhoneScreen
      title={title}
      onClose={onClose}
      done={false}
      routed={routed}
      // The pins are fixed, out of the bar's flow, so the bar is their height itself and its
      // title sits on their middle line.
      barClassName={`min-h-[calc(var(--phone-pin-top)+48px)] gap-2 pt-(--phone-pin-top) ${right} pb-2 pl-[calc(var(--phone-pin-left)+48px)]`}
      titleClassName={BAR_TITLE}
      back={<BackLink pinned crumb={{ label: back, onClick: onClose }} />}
      actions={more !== undefined && <HeadMore title={moreTitle}>{more}</HeadMore>}
    >
      {children}
    </PhoneScreen>
  );
}
