import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import type { ReactNode } from "react";
import type { Mode } from "./MessageEditor";
import { LINK, MUTED, SEG } from "./ui";

const ITEM =
  "grid w-full cursor-pointer grid-cols-[18px_minmax(0,1fr)] gap-x-[10px] gap-y-[3px] rounded-sm px-3 py-2 text-left text-inherit [border:0] [font:inherit] focus-visible:[outline:2px_solid_var(--color-accent)] focus-visible:outline-offset-2 phone:min-h-[44px]";
const STEP =
  "mt-[2px] grid h-[18px] w-[18px] place-items-center [align-self:start] rounded-[50%] text-[10px] font-bold [grid-row:span_3]";
const EDITED =
  "rounded-pill bg-accent-100 px-[8px] py-[1px] font-body text-[11px] font-semibold text-accent-800";

/** One message in the list: its place in the order, its name, when it goes, and a tag. The
 * Buyer messages tab and the Orders page's Follow-up messages tab share it. */
export function MessageListItem({
  step,
  title,
  edited,
  when,
  tag,
  current,
  onChoose,
}: {
  step: number;
  title: string;
  edited: boolean;
  when: string;
  tag: ReactNode;
  current: boolean;
  onChoose: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        className={
          current
            ? `${ITEM} [background:var(--color-bg)] [box-shadow:var(--shadow-sm)]`
            : `${ITEM} [background:transparent] hover:[background:color-mix(in_srgb,var(--color-text)_6%,transparent)]`
        }
        aria-current={current || undefined}
        onClick={onChoose}
      >
        <span
          className={
            current
              ? `${STEP} bg-accent text-bg [border:1.5px_solid_var(--color-accent)]`
              : `${STEP} [border:1.5px_solid_color-mix(in_srgb,var(--color-text)_35%,transparent)]`
          }
        >
          {step}
        </span>
        <span className="flex items-center gap-[6px] text-[14px] font-semibold">
          {title}
          {edited && <span className={EDITED}>Edited</span>}
        </span>
        <span className="text-[12.5px] text-ink-60">{when}</span>
        <span className="mt-[2px]">{tag}</span>
      </button>
    </li>
  );
}

/** A message's head: back to the list on a phone, its name, a line under it, and Preview or
 * Edit. */
export function MessageHead({
  title,
  edited,
  subtitle,
  mode,
  onMode,
  onBack,
}: {
  title: string;
  edited: boolean;
  subtitle: string;
  mode: Mode;
  onMode: (mode: Mode) => void;
  onBack: (() => void) | undefined;
}) {
  return (
    <>
      {onBack && (
        <button type="button" className={`btn btn-ghost ${LINK}`} onClick={onBack}>
          <CaretLeftIcon size={14} /> All messages
        </button>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="mx-0 mt-0 mb-[2px] text-[20px]">
            {title} {edited && <span className={EDITED}>Edited</span>}
          </h3>
          <span className={MUTED}>{subtitle}</span>
        </div>
        <ModeSwitch mode={mode} onMode={onMode} />
      </div>
    </>
  );
}

export function ModeSwitch({ mode, onMode }: { mode: Mode; onMode: (mode: Mode) => void }) {
  return (
    <div className={SEG} role="radiogroup" aria-label="View">
      {(["preview", "edit"] as const).map((m) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={mode === m}
          className={`seg-opt${mode === m ? " seg-opt--on" : ""}`}
          onClick={() => onMode(m)}
        >
          {m === "preview" ? "Preview" : "Edit"}
        </button>
      ))}
    </div>
  );
}
