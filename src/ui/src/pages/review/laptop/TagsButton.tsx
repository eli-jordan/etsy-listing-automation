import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { useRef } from "react";
import { Tags } from "../parts/Tags";
import { countOf } from "../reviewRules";

/** The count of the tags, which opens them over the lower part of the wall. */
export function TagsButton({
  tags,
  open,
  onOpen,
  onChange,
}: {
  tags: readonly string[];
  open: boolean;
  onOpen: (on: boolean) => void;
  onChange: (tags: string[]) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  return (
    <div ref={frame}>
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => onOpen(!open)}
        className="btn-quiet m-0 -ml-[8px] text-md leading-[1.3] aria-expanded:text-accent-700"
      >
        {countOf(tags)}
        <CaretDownIcon
          weight="bold"
          className={`text-[11px] ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>
      {open && (
        <Tags
          tags={tags}
          frame={frame}
          onChange={onChange}
          onClose={() => onOpen(false)}
          className="absolute bottom-full left-0 z-2 min-h-[calc(var(--colour)+28px)] w-full rounded-[12px] p-[18px] whitespace-normal [background:var(--color-neutral-100)] [box-shadow:var(--shadow-md)]"
        />
      )}
    </div>
  );
}
