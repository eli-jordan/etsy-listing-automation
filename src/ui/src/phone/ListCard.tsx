import { type ReactNode, useRef } from "react";
import { Link } from "react-router-dom";
import { useLongPress } from "./useLongPress";
import { useSwipeReveal } from "./useSwipeReveal";

/** One round action behind a card: a button, or a link (in a new tab unless `newTab` is false,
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

export type CardTint = "needs" | "warn" | "quiet";

const SLOT = 64;
const GAP = 6;

const TONES: Record<SwipeAction["tone"], string> = {
  ok: "bg-accent-2",
  undo: "bg-neutral-500",
  bad: "bg-danger",
  link: "bg-accent",
  plain: "bg-neutral-700",
};

const TINTS: Record<CardTint, string> = {
  needs: "bg-[color-mix(in_srgb,var(--color-accent)_9%,var(--color-bg))]",
  warn: "bg-[color-mix(in_srgb,var(--color-warning)_16%,var(--color-bg))]",
  quiet: "bg-ink-4",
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

/** Covers the whole card, so a tap anywhere on it opens what it shows. */
const STRETCHED =
  "flex min-w-0 flex-1 cursor-pointer justify-start p-0 text-left text-text no-underline [border:0] [background:transparent] [font:inherit] after:absolute after:inset-0 after:z-[1] after:content-[''] [-webkit-user-drag:none]";

function Heading({
  open,
  label,
  children,
}: {
  open: string | (() => void) | undefined;
  label: string | undefined;
  children: ReactNode;
}) {
  if (typeof open === "string")
    return (
      <Link className={STRETCHED} to={open} draggable={false} aria-label={label}>
        {children}
      </Link>
    );
  if (open)
    return (
      <button type="button" className={STRETCHED} onClick={open} aria-label={label}>
        {children}
      </button>
    );
  return <span className="flex min-w-0 flex-1">{children}</span>;
}

/** A phone list's card: a tinted header row (`title`, then `aside` at its end), then the body.
 * A tap anywhere opens it (`open`: a route or a handler, named `openLabel` when the title
 * doesn't say what it opens); controls in the body sit above that.
 * Swiped left it shows `actions` as round buttons, and a tap on one runs it; none, no swipe.
 * Held, it calls `onHold` with where the finger is, for a menu. */
export function ListCard({
  title,
  aside,
  tint,
  open,
  openLabel,
  actions,
  onHold,
  muted = false,
  children,
}: {
  title: ReactNode;
  aside?: ReactNode;
  tint: CardTint;
  open?: string | (() => void);
  openLabel?: string;
  actions: SwipeAction[];
  onHold?: (x: number, y: number) => void;
  muted?: boolean;
  children: ReactNode;
}) {
  const width = actions.length === 0 ? 0 : actions.length * (SLOT + GAP) + GAP;
  const slide = useRef<HTMLDivElement>(null);
  const swipe = useSwipeReveal(slide, width);
  const press = useLongPress(onHold);
  return (
    <li className="relative list-none">
      {swipe.offset < 0 && (
        <div
          className="absolute inset-y-0 right-0 flex items-center justify-end pr-[4px]"
          style={{ gap: GAP, width }}
        >
          {actions.map((action) => (
            <RoundAction key={action.label} action={action} onDone={swipe.close} />
          ))}
        </div>
      )}
      <div
        ref={slide}
        className={`relative select-none [-webkit-touch-callout:none] ${swipe.dragging ? "" : "motion-safe:[transition:transform_0.3s_ease-out]"}`}
        style={{ transform: `translateX(${swipe.offset}px)` }}
        onPointerDownCapture={swipe.onPointerDownCapture}
        onClickCapture={swipe.onClickCapture}
        {...press}
      >
        <div
          className={`relative overflow-hidden rounded-[12px] border border-divider [-webkit-tap-highlight-color:transparent] has-[a:active,button:active]:bg-[color-mix(in_srgb,var(--color-text)_4%,var(--color-surface))] ${muted ? "bg-[color-mix(in_srgb,var(--color-neutral-200)_60%,var(--color-bg))]" : "bg-surface"}`}
        >
          <div
            className={`flex min-h-[40px] min-w-0 items-center justify-between gap-2 border-b border-b-divider px-3 py-2 ${TINTS[tint]}`}
          >
            <Heading open={open} label={openLabel}>
              {title}
            </Heading>
            {aside}
          </div>
          <div className="flex gap-3 p-3 [&_:is(a,button,select)]:relative [&_:is(a,button,select)]:z-[2]">
            {children}
          </div>
        </div>
      </div>
    </li>
  );
}

/** The cards of a phone list. */
export function ListCards({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-[10px] px-0 pt-[4px] pb-3" aria-label={label}>
      {children}
    </ul>
  );
}
