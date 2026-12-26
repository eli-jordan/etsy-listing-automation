import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { LAYERS_FAILED } from "../../../hooks/useLayersShown";
import type { Picture } from "./usePicture";

const OVER = "pointer-events-none absolute z-1 text-center text-xs leading-[1.35] text-ink-muted";

/** What went wrong with a picture, over its place, with the way to try again. Beside the button
 * the picture is in, since one button can't hold another. */
export function Trouble({
  picture,
  name,
  small = false,
}: {
  picture: Picture;
  name: string;
  /** On a tile, whose room is for two short lines. */
  small?: boolean;
}) {
  if (!picture.failed && !picture.plain) return null;
  const retry = (
    <button
      type="button"
      aria-label={`Retry ${name}`}
      onClick={picture.retry}
      className="pointer-events-auto relative inline-flex pointer-coarse:after:absolute pointer-coarse:after:-inset-x-[4px] pointer-coarse:after:-inset-y-[11px] pointer-coarse:after:content-[''] items-center gap-[5px] rounded-pill border-0 px-[10px] py-[4px] font-body text-xs font-semibold text-text [background:var(--color-neutral-100)] [box-shadow:0_0_0_1px_var(--color-neutral-400)] hover:text-accent-600"
    >
      <ArrowClockwiseIcon weight="bold" aria-hidden="true" /> Retry
    </button>
  );
  if (picture.failed)
    return (
      <span className={`${OVER} inset-0 flex flex-col items-center justify-center gap-[6px]`}>
        <span>Didn&apos;t load</span>
        {retry}
      </span>
    );
  return (
    <span
      role="note"
      className={`${OVER} inset-x-0 bottom-0 flex flex-wrap items-center justify-center gap-[6px] rounded-b-[8px] bg-[color-mix(in_srgb,var(--color-warning)_22%,var(--color-neutral-100))] p-[5px]`}
    >
      <span title={small ? LAYERS_FAILED : undefined}>{small ? "No layers" : LAYERS_FAILED}</span>
      {retry}
    </span>
  );
}
