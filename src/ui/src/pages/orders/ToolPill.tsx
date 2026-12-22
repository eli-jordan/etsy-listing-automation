import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";

/** The pill in a picture's upper-left corner. */
export const ON_PICTURE = "absolute top-[8px] left-[8px] z-[2] [box-shadow:var(--shadow-sm)]";

/** The pill beside a design or on its mockup that opens its tool. `label` says of what, and
 * `className` places it. A finger gets some room round it. */
export function ToolPill({
  word,
  label,
  onClick,
  className = "relative",
}: {
  word: string;
  label: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`inline-flex cursor-pointer items-center gap-[5px] rounded-pill border border-divider pt-[4px] pr-[10px] pb-[4px] pl-[8px] font-[inherit] text-sm leading-[inherit] font-semibold text-text [background:color-mix(in_srgb,var(--color-bg)_92%,transparent)] hover:border-accent hover:text-accent-700 pointer-coarse:before:absolute pointer-coarse:before:-inset-[6px] [&_svg]:text-md ${className}`}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <PencilSimpleIcon weight="bold" aria-hidden="true" />
      {word}
    </button>
  );
}
