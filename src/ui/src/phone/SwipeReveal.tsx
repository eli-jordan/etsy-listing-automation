import { type FocusEvent, type ReactNode, useRef } from "react";
import { useLongPress } from "./useLongPress";
import { useSwipeReveal } from "./useSwipeReveal";

/** One round action behind a row: a button, or a link (in a new tab unless `newTab` is false,
 * as for an app's own URL scheme) that also runs `onPress` as it opens. */
export type SwipeAction = {
  label: string;
  /** The word under the button, when `label` is too long for it. */
  short?: string;
  icon: ReactNode;
  tone: "ok" | "undo" | "bad" | "link" | "plain";
  onPress?: () => void;
  href?: string;
  newTab?: boolean;
};

const SLOT = 64;
const GAP = 6;

const TONES: Record<SwipeAction["tone"], string> = {
  ok: "bg-accent-2",
  undo: "bg-neutral-500",
  bad: "bg-danger",
  link: "bg-accent",
  plain: "bg-neutral-700",
};

const SLOT_CLASS =
  "flex w-[64px] flex-none cursor-pointer flex-col items-center gap-[5px] p-0 text-text no-underline [border:0] [background:transparent] [font:inherit] [-webkit-tap-highlight-color:transparent] active:[&>span:first-child]:[transform:scale(0.95)]";

function RoundAction({ action, onDone }: { action: SwipeAction; onDone: () => void }) {
  const face = (
    <>
      <span
        className={`grid size-[52px] place-items-center rounded-[50%] text-[#fff] [box-shadow:0_6px_18px_rgb(0_0_0/18%)] [&>svg]:size-[24px] ${TONES[action.tone]}`}
      >
        {action.icon}
      </span>
      <span
        className="max-w-full text-center text-xs leading-[1.2] font-semibold text-ink-muted"
        aria-hidden="true"
      >
        {action.short ?? action.label}
      </span>
    </>
  );
  if (action.href)
    return (
      <a
        className={SLOT_CLASS}
        aria-label={action.label}
        href={action.href}
        target={action.newTab === false ? undefined : "_blank"}
        rel="noreferrer"
        onClick={() => {
          onDone();
          action.onPress?.();
        }}
      >
        {face}
      </a>
    );
  return (
    <button
      type="button"
      className={SLOT_CLASS}
      aria-label={action.label}
      onClick={() => {
        onDone();
        action.onPress?.();
      }}
    >
      {face}
    </button>
  );
}

/**
 * A phone list row that slides left over its round `actions` (`useSwipeReveal`): a tap on one
 * runs it, a swipe back or a tap anywhere else covers them again, and with none there is no
 * swipe. Held, it calls `onHold` with where the finger is, for a menu.
 *
 * It renders the actions and the sliding row as siblings, so the caller's list item, which must
 * be `relative`, holds both. With `reachable` the actions stay in the page while covered, so
 * Tab and a screen reader find them, and focusing one slides the row open.
 */
export function SwipeReveal({
  actions,
  onHold,
  reachable = false,
  className = "",
  children,
}: {
  actions: SwipeAction[];
  onHold?: (x: number, y: number) => void;
  reachable?: boolean;
  /** The sliding row's own look. */
  className?: string;
  children: ReactNode;
}) {
  const width = actions.length === 0 ? 0 : actions.length * (SLOT + GAP) + GAP;
  const slide = useRef<HTMLDivElement>(null);
  const swipe = useSwipeReveal(slide, width);
  const press = useLongPress(onHold);
  const shut = swipe.offset >= 0;
  const leave = (event: FocusEvent) => {
    const next = event.relatedTarget;
    if (!(next instanceof Node) || !event.currentTarget.contains(next)) swipe.close();
  };
  return (
    <>
      {width > 0 && (!shut || reachable) && (
        <div
          className={`absolute inset-y-0 right-0 flex items-center justify-end pr-[4px] ${shut ? "opacity-0" : ""}`}
          style={{ gap: GAP, width }}
          onFocus={swipe.open}
          onBlur={leave}
        >
          {actions.map((action) => (
            <RoundAction key={action.label} action={action} onDone={swipe.close} />
          ))}
        </div>
      )}
      <div
        ref={slide}
        className={`relative select-none [-webkit-touch-callout:none] ${swipe.dragging ? "" : "motion-safe:[transition:transform_0.3s_ease-out]"} ${className}`.trimEnd()}
        style={{ transform: `translateX(${swipe.offset}px)` }}
        onPointerDownCapture={swipe.onPointerDownCapture}
        onClickCapture={swipe.onClickCapture}
        {...press}
      >
        {children}
      </div>
    </>
  );
}
