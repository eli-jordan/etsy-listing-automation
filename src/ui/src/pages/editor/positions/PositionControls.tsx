import type { ReactNode } from "react";
import type { Positioning } from "./usePositioning";
import { Switch } from "../../../components/ui/Switch";

/** Fit, Reset and the Adjust position switch; a phone's image page, which adjusts in place,
 * finishes with `onDone` in place of the switch. */
export function PositionControls({
  positioning,
  onDone,
  children,
}: {
  positioning: Positioning;
  onDone?: () => void;
  children?: ReactNode;
}) {
  const unavailable = positioning.waiting && !positioning.on;
  const inPlace = onDone !== undefined;
  return (
    <span
      className={
        inPlace
          ? "flex flex-wrap items-center justify-between gap-3"
          : "flex items-center gap-3 flex-none"
      }
    >
      {positioning.fit !== null && (
        <button type="button" className="btn btn-primary btn-sm" onClick={positioning.fit}>
          Fit within limits
        </button>
      )}
      {!positioning.on && children}
      {positioning.reset !== null && (
        <button
          type="button"
          className={inPlace ? "btn-link min-h-[44px] text-base" : "btn-link text-md"}
          disabled={positioning.reset.run === null}
          onClick={positioning.reset.run ?? undefined}
        >
          {positioning.reset.label}
        </button>
      )}
      {inPlace ? (
        <button type="button" className="btn btn-primary min-h-[44px]" onClick={onDone}>
          Done
        </button>
      ) : (
        <label className="inline-flex cursor-pointer items-center gap-2 whitespace-nowrap text-md text-neutral-700">
          <span>Adjust position</span>
          <Switch
            checked={positioning.on}
            onChange={positioning.toggle}
            label="Adjust position"
            unavailable={unavailable}
          />
        </label>
      )}
    </span>
  );
}

export function PositionNote({ note }: { note: Positioning["note"] }) {
  if (note === null) return null;
  return (
    <span
      className={note.warn ? "text-sm font-semibold text-warning-ink" : "text-sm text-neutral-600"}
    >
      {note.text}
    </span>
  );
}

export function PositionGlyph() {
  return (
    <svg
      width={12}
      height={12}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" />
    </svg>
  );
}
