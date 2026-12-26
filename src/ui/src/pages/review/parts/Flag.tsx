import { FlagIcon } from "@phosphor-icons/react/dist/csr/Flag";
import type { MouseEvent } from "react";
import { RING_ON_PHOTO } from "./buttons";
import { Key } from "./Key";

const says = (on: boolean) => (on ? "Remove the flag" : "Something is wrong with this one");
const ON = "text-warning-ink [background:var(--color-warning)]";

/** The second click of a double click would take the flag off again. */
const onceFor = (onFlag: () => void) => (event: MouseEvent) => {
  if (event.detail < 2) onFlag();
};

/** Flags the image it is on, in words. */
export function Flag({
  on,
  onFlag,
  className,
}: {
  on: boolean;
  onFlag: () => void;
  /** The look of what is on the image with it, without a colour. */
  className: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      title={says(on)}
      onClick={onceFor(onFlag)}
      className={`${className} cursor-pointer ${on ? ON : "text-text [background:rgb(255_254_251/94%)] hover:text-accent-600"}`}
    >
      <FlagIcon weight={on ? "fill" : "bold"} className="flex-none" aria-hidden="true" />
      {on ? "Flagged" : "Flag"}
      <Key>F</Key>
    </button>
  );
}

const CORNER = `${RING_ON_PHOTO} absolute top-[6px] right-[6px] z-1 grid size-[30px] place-items-center rounded-[50%] text-[15px]`;

const CORNER_ON = `${ON} hover:[background:color-mix(in_srgb,var(--color-warning)_82%,var(--color-warning-ink))]`;
const CORNER_OFF =
  "text-text opacity-0 [background:rgb(255_254_251/94%)] group-hover:opacity-100 hover:[background:color-mix(in_srgb,var(--color-warning)_22%,var(--color-neutral-100))] focus-visible:opacity-100";

/** The same in a tile's corner: there when the tile is pointed at, and for as long as it is
 * flagged. */
export function CornerFlag({
  on,
  name,
  onFlag,
}: {
  on: boolean;
  /** The image's. */
  name: string;
  /** None for the image at the left, which has its flag there. */
  onFlag: (() => void) | null;
}) {
  if (onFlag === null)
    return (
      on && (
        <span className={`${CORNER} pointer-events-none ${ON}`}>
          <FlagIcon weight="fill" aria-hidden="true" />
        </span>
      )
    );
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={`Flag ${name}`}
      title={says(on)}
      onClick={onceFor(onFlag)}
      className={`${CORNER} cursor-pointer border-0 p-0 ${on ? CORNER_ON : CORNER_OFF}`}
    >
      <FlagIcon weight={on ? "fill" : "bold"} aria-hidden="true" />
    </button>
  );
}
