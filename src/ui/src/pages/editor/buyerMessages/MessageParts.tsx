import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import type { ReactNode } from "react";
import type { Mode } from "./MessageDetail";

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
        className="bm-item"
        aria-current={current || undefined}
        onClick={onChoose}
      >
        <span className="bm-item__step">{step}</span>
        <span className="bm-item__title">
          {title}
          {edited && <span className="bm-edited">Edited</span>}
        </span>
        <span className="bm-item__when">{when}</span>
        <span className="bm-item__source">{tag}</span>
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
        <button type="button" className="btn btn-ghost bm-link" onClick={onBack}>
          <CaretLeftIcon size={14} /> All messages
        </button>
      )}
      <div className="bm-detail__head">
        <div>
          <h3 className="bm-detail__title">
            {title} {edited && <span className="bm-edited">Edited</span>}
          </h3>
          <span className="bm-muted">{subtitle}</span>
        </div>
        <ModeSwitch mode={mode} onMode={onMode} />
      </div>
    </>
  );
}

export function ModeSwitch({ mode, onMode }: { mode: Mode; onMode: (mode: Mode) => void }) {
  return (
    <div className="seg bm-seg" role="radiogroup" aria-label="View">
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
