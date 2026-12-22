import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { proto } from "../proto/flags";
import { type SwipeAction, SwipeReveal } from "./SwipeReveal";

export type { SwipeAction } from "./SwipeReveal";

export type CardTint = "needs" | "warn" | "quiet";

const TINTS: Record<CardTint, string> = {
  needs: "bg-[color-mix(in_srgb,var(--color-accent)_9%,var(--color-bg))]",
  warn: "bg-[color-mix(in_srgb,var(--color-warning)_16%,var(--color-bg))]",
  quiet: "bg-ink-4",
};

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
      <Link
        className={STRETCHED}
        to={open}
        draggable={false}
        aria-label={label}
        viewTransition={proto("instant")}
        onClick={(event) => {
          if (!proto("instant")) return;
          let box: Element | null = event.currentTarget;
          while (box && !box.querySelector("img")) box = box.parentElement;
          const photo = box?.querySelector("img");
          if (photo) photo.style.viewTransitionName = "order-photo";
        }}
      >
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
  return (
    <li className="relative list-none">
      <SwipeReveal actions={actions} {...(onHold === undefined ? {} : { onHold })}>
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
      </SwipeReveal>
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
