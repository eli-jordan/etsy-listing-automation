import { PaintBrushIcon } from "@phosphor-icons/react/dist/csr/PaintBrush";
import { TShirtIcon } from "@phosphor-icons/react/dist/csr/TShirt";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { STRETCHED } from "./ListCard";
import { type SwipeAction, SwipeReveal } from "./SwipeReveal";

/** What a card's ground says: `late`, a date at risk; `warn`, something that needs a look;
 * `plain`; or, quieter each time, `waiting` and `done`. */
export type CardGround = "late" | "warn" | "plain" | "waiting" | "done";

/** Each sets `--ground`, which the picture's badge is ringed in. */
const GROUNDS: Record<CardGround, string> = {
  late: "[--ground:color-mix(in_srgb,var(--color-danger)_14%,var(--color-neutral-100))] [box-shadow:var(--shadow-sm)]",
  warn: "[--ground:color-mix(in_srgb,var(--color-warning)_17%,var(--color-neutral-100))] [box-shadow:var(--shadow-sm)]",
  plain: "[--ground:var(--color-neutral-100)] [box-shadow:var(--shadow-sm)]",
  waiting:
    "[--ground:color-mix(in_srgb,var(--color-neutral-100)_80%,var(--color-bg))] [box-shadow:inset_0_0_0_1px_var(--color-divider)]",
  done: "[--ground:color-mix(in_srgb,var(--color-neutral-100)_45%,var(--color-bg))]",
};

/** The picture's size and corners. */
export const CARD_PICTURE = "size-[80px] rounded-[12px] [@media(max-width:389px)]:size-[68px]";

const TITLE =
  "min-w-0 font-heading text-[19px] leading-[1.15] font-bold tracking-[-0.015em] [@media(max-width:389px)_and_(not_(max-width:374px))]:text-[18px] [@media(max-width:374px)]:text-[17px]";

/** The controls in a card sit above its stretched link. */
const CONTROLS = "[&_:is(a,button)]:relative [&_:is(a,button)]:z-[2]";

/** Made to order or not, as a badge on the picture's corner. */
function KindBadge({ custom, label }: { custom: boolean; label: string }) {
  return (
    <span
      className={`pointer-events-none absolute right-[-4px] bottom-[-4px] z-[3] grid size-[21px] place-items-center rounded-[50%] [box-shadow:0_0_0_2px_var(--ground)] [&>svg]:size-[12px] ${custom ? "bg-accent-2-200 text-accent-2-800" : "bg-accent-200 text-accent-800"}`}
      role="img"
      aria-label={label}
    >
      {custom ? <PaintBrushIcon weight="bold" /> : <TShirtIcon weight="bold" />}
    </span>
  );
}

/** A phone list's card led by its picture (`CARD_PICTURE`): the title and `aside` beside it, the
 * `children` lines under them, and `foot` across the card. A tap anywhere opens `to`; controls sit
 * above that. Swiped left it shows `actions`; held, it calls `onHold` with where the finger is. */
export function PictureCard({
  to,
  title,
  titleClassName = "",
  label,
  aside,
  ground,
  picture,
  kind,
  actions,
  onHold,
  foot,
  children,
}: {
  to: string;
  title: string;
  titleClassName?: string;
  /** What the card opens, when the title alone doesn't say. */
  label?: string;
  aside?: ReactNode;
  ground: CardGround;
  picture: ReactNode;
  kind: { custom: boolean; label: string };
  actions: SwipeAction[];
  onHold?: (x: number, y: number) => void;
  foot?: ReactNode;
  children: ReactNode;
}) {
  return (
    <li className="relative list-none">
      <SwipeReveal actions={actions} {...(onHold === undefined ? {} : { onHold })}>
        <article
          className={`relative rounded-[18px] bg-(--ground) px-[12px] pt-[11px] pb-[10px] [-webkit-tap-highlight-color:transparent] has-[a:active]:[filter:brightness(0.97)] ${GROUNDS[ground]}`}
        >
          <div className="flex gap-[11px]">
            <span className={`relative flex flex-none self-start ${CONTROLS}`}>
              {picture}
              <KindBadge {...kind} />
            </span>
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="mb-[2px] flex items-start justify-between gap-2">
                <Link className={STRETCHED} to={to} draggable={false} aria-label={label}>
                  <span className={`${TITLE} ${titleClassName}`}>{title}</span>
                </Link>
                {aside}
              </div>
              <div className={`flex min-w-0 flex-col ${CONTROLS}`}>{children}</div>
            </div>
          </div>
          {foot && <div className={`mt-[8px] ${CONTROLS}`}>{foot}</div>}
        </article>
      </SwipeReveal>
    </li>
  );
}

/** The cards of a list of `PictureCard`s. */
export function PictureCards({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-[8px] p-0" aria-label={label}>
      {children}
    </ul>
  );
}
