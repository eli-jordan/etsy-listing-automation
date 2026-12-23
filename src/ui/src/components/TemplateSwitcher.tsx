import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { type ReactNode, useId, useRef, useState } from "react";
import { templateThumbnailUrl } from "../api/calibrator";
import type { TemplateRename } from "../hooks/useTemplateRename";
import { PhoneSheet } from "../phone/PhoneSheet";
import { usePager } from "../phone/usePager";
import { stepPosition } from "./templateStep";
import { ErrorText } from "./ui/ErrorText";
import { EmptyThumb } from "./ui/EmptyState";

/** Swipes on the header only: on the photo a finger drags the box's corners. */

/** One button between two arrows: followed 1:1 it would slide over them. */
const DRAG_FOLLOW = 0.35;

const STEP =
  "grid size-[44px] place-items-center rounded-pill [border:0] [background:transparent] p-0 text-text disabled:opacity-25 [&_svg]:size-[20px]";

interface SwitcherProps {
  names: readonly string[];
  selected: string;
  onSelect: (name: string) => void;
  onOpen: () => void;
  statusChip: ReactNode;
  contentsAndSaveState: ReactNode;
}

function Thumb({ name }: { name: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (failed === name) return <EmptyThumb className="size-[44px] flex-none rounded-md" />;
  return (
    <img
      className="size-[44px] flex-none rounded-md bg-neutral-200 object-cover"
      src={templateThumbnailUrl(name)}
      alt=""
      onError={() => setFailed(name)}
    />
  );
}

export function TemplateSwitcher({
  names,
  selected,
  onSelect,
  onOpen,
  statusChip,
  contentsAndSaveState,
}: SwitcherProps) {
  const zone = useRef<HTMLDivElement>(null);
  const current = useRef<HTMLButtonElement>(null);
  const { previous, next } = usePager(zone, {
    items: names,
    current: selected,
    onPick: onSelect,
    moves: current,
    follow: DRAG_FOLLOW,
  });

  return (
    <div
      ref={zone}
      className="tswitch grid grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-1 overflow-x-clip"
    >
      <button
        type="button"
        className={STEP}
        aria-label="Previous template"
        disabled={!previous}
        onClick={() => {
          if (previous) onSelect(previous);
        }}
      >
        <CaretLeftIcon aria-hidden="true" />
      </button>
      <button
        ref={current}
        type="button"
        className="tswitch__current flex min-h-[56px] min-w-0 items-center gap-2 rounded-lg border border-divider [background:var(--color-surface)] [padding:6px_10px_6px_6px] text-left text-text [transition:transform_0.18s_ease-out]"
        aria-haspopup="dialog"
        aria-label={`Template ${selected}, ${stepPosition(names, selected) ?? ""}. Choose another`}
        onClick={onOpen}
      >
        <Thumb name={selected} />
        <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
          <span className="flex min-w-0 items-center gap-[4px]">
            <span className="tswitch__name line-clamp-2 min-w-0 font-body text-md leading-[1.25] font-semibold wrap-anywhere">
              {selected}
            </span>
            <CaretDownIcon className="size-[14px] flex-none opacity-60" aria-hidden="true" />
          </span>
          <span className="flex items-center gap-2 text-sm [&_.tag]:px-[8px] [&_.tag]:py-[1px] [&_.tag]:text-xs">
            {statusChip}
            <span className="whitespace-nowrap text-ink-soft tabular-nums">
              {stepPosition(names, selected)}
            </span>
          </span>
        </span>
      </button>
      <button
        type="button"
        className={STEP}
        aria-label="Next template"
        disabled={!next}
        onClick={() => {
          if (next) onSelect(next);
        }}
      >
        <CaretRightIcon aria-hidden="true" />
      </button>
      <div className="col-span-full flex flex-wrap justify-center gap-x-2 gap-y-[2px] text-sm">
        {contentsAndSaveState}
      </div>
    </div>
  );
}

/** The name on a phone opens the list of templates, so renaming has a row in it. */
function RenameRow({ name, rename }: { name: string; rename: TemplateRename }) {
  const [text, setText] = useState<string | null>(null);
  const inputId = useId();
  if (text === null) {
    return (
      <div className="flex items-center gap-2 border-b border-b-divider px-0 py-2 phone-landscape:py-[2px]">
        <span className="min-w-0 flex-1 text-md font-semibold wrap-anywhere">{name}</span>
        <button
          type="button"
          className="btn btn-secondary min-h-[44px]"
          onClick={() => setText(name)}
        >
          Rename
        </button>
      </div>
    );
  }
  const trimmed = text.trim();
  const refused = rename.refusal !== null && rename.refusal.name === trimmed;
  return (
    <form
      className="flex flex-col gap-2 border-b border-b-divider pb-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (trimmed === "" || trimmed === name) setText(null);
        else void rename.commit(trimmed);
      }}
    >
      <label htmlFor={inputId} className="text-sm font-semibold">
        Template name
      </label>
      <input
        id={inputId}
        className="input"
        value={text}
        readOnly={rename.busy}
        autoFocus
        onChange={(event) => setText(event.target.value)}
      />
      {refused && <ErrorText className="text-md">{rename.refusal?.message}</ErrorText>}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn btn-ghost min-h-[44px]" onClick={() => setText(null)}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary min-h-[44px]" disabled={rename.busy}>
          {rename.busy ? "Renaming…" : "Save name"}
        </button>
      </div>
    </form>
  );
}

interface SheetProps {
  selected: string;
  rename: TemplateRename;
  onClose: () => void;
  children: ReactNode;
}

/** A `PhoneSheet`, on the body, where the calibrator's narrow-width rules
 * (which fold the rail away) do not reach its copy of the rail. */
export function TemplateSheet({ selected, rename, onClose, children }: SheetProps) {
  return (
    <PhoneSheet
      title="Templates"
      onClose={onClose}
      className="tsheet tsheet__dialog h-[calc(100dvh-56px)] gap-2 phone-landscape:h-[calc(100dvh-12px)]"
    >
      <RenameRow key={selected} name={selected} rename={rename} />
      {children}
    </PhoneSheet>
  );
}
