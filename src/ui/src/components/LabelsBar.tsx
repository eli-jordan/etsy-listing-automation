import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useEffect, useRef, useState } from "react";
import { LABEL_CAP_MESSAGE, MAX_LABELS, labelRefusal, tidiedLabel } from "./labelRules";

const MAX_SUGGESTIONS = 6;

function suggestable(catalogLabels: string[], held: string[]): string[] {
  const holds = new Set(held.map(tidiedLabel));
  const tidied = new Set(catalogLabels.map(tidiedLabel));
  return [...tidied].filter((label) => !holds.has(label) && labelRefusal(label) === null).sort();
}

function Option({ onPick, children }: { onPick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={false}
      className="flex w-full cursor-pointer items-center justify-start gap-2 rounded-sm [border:none] [background:transparent] px-2 py-[6px] text-left font-body text-[13px] [line-height:normal] font-normal text-text hover:[background:color-mix(in_srgb,var(--color-accent)_12%,transparent)]"
      onClick={onPick}
    >
      {children}
    </button>
  );
}

function AddLabel({
  suggestions,
  held,
  onAdd,
  onClose,
}: {
  suggestions: string[];
  held: string[];
  onAdd: (label: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const term = tidiedLabel(text);
  const shown = suggestions.filter((label) => label.includes(term)).slice(0, MAX_SUGGESTIONS);
  const isNew =
    term.length > 0 && !suggestions.includes(term) && !held.map(tidiedLabel).includes(term);
  const reason = isNew ? labelRefusal(term) : null;
  const creatable = isNew && reason === null;

  const onEnter = () => {
    const label = shown[0] ?? (creatable ? term : null);
    if (term && label) onAdd(label);
  };

  return (
    <div className="relative">
      <input
        className="input w-[200px] py-[4px] text-md"
        autoFocus
        aria-label="Add a label"
        placeholder="Add a label…"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== "Escape") return;
          event.preventDefault();
          if (event.key === "Enter") onEnter();
          else onClose();
        }}
      />
      {(shown.length > 0 || isNew) && (
        <div className="absolute top-[calc(100%+4px)] left-0 z-20 w-[220px] p-1 rounded-md bg-neutral-100 [box-shadow:var(--shadow-lg)]">
          <div role="listbox" aria-label="Label suggestions">
            {shown.map((label) => (
              <Option key={label} onPick={() => onAdd(label)}>
                {label}
              </Option>
            ))}
            {creatable && (
              <Option onPick={() => onAdd(term)}>
                <PlusIcon className="size-[14px] flex-none" /> Create “{term}”
              </Option>
            )}
          </div>
          {reason && <p className="m-0 px-2 py-[6px] text-sm text-danger-700">{reason}</p>}
        </div>
      )}
    </div>
  );
}

export function LabelsBar({
  saved,
  draft,
  catalogLabels,
  failure,
  onChange,
}: {
  saved: string[];
  draft: string[];
  catalogLabels: string[];
  failure: string | null;
  onChange: (labels: string[]) => void;
}) {
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const closing = useRef(false);
  const full = draft.length >= MAX_LABELS;

  useEffect(() => {
    if (adding || !closing.current) return;
    closing.current = false;
    addButton.current?.focus();
  }, [adding]);

  const close = () => {
    closing.current = true;
    setAdding(false);
  };

  return (
    <div
      className="flex flex-wrap items-center gap-2 min-h-[34px] mb-3 phone:flex-wrap phone:gap-y-2"
      role="group"
      aria-label="Labels"
    >
      <span className="text-md font-semibold">Labels</span>
      {saved.map((label) => (
        <span
          key={label}
          className="tag tag-neutral gap-1 border border-divider pr-[4px] text-sm phone:min-h-[40px]"
        >
          {label}
          <button
            type="button"
            className="inline-flex size-[16px] cursor-pointer rounded-pill [border:none] [background:transparent] p-[3px] text-inherit hover:[background:color-mix(in_srgb,var(--color-accent)_20%,transparent)] phone:m-[-6px] phone:size-[44px] phone:p-[15px] [&_svg]:size-full"
            aria-label={`Remove ${label}`}
            onClick={() => onChange(draft.filter((held) => held !== label))}
          >
            <XIcon weight="bold" />
          </button>
        </span>
      ))}
      {adding ? (
        <AddLabel
          suggestions={suggestable(catalogLabels, draft)}
          held={draft}
          onAdd={(label) => {
            onChange([...draft, label]);
            close();
          }}
          onClose={close}
        />
      ) : (
        <button
          ref={addButton}
          type="button"
          className="inline-flex cursor-pointer items-center gap-1 rounded-pill border border-dashed border-neutral-500 [background:transparent] px-[10px] py-[3px] font-body text-[12px] [line-height:normal] font-medium text-text hover:not-disabled:border-accent hover:not-disabled:text-accent-700 disabled:cursor-not-allowed disabled:opacity-55 phone:min-h-[40px]"
          disabled={full}
          title={full ? LABEL_CAP_MESSAGE : undefined}
          onClick={() => setAdding(true)}
        >
          <PlusIcon className="size-[14px] flex-none" /> Add label
        </button>
      )}
      {full && <span className="text-md text-ink-soft">{LABEL_CAP_MESSAGE}</span>}
      {failure && (
        <p className="m-0 text-md text-danger-700" role="alert">
          {failure}
        </p>
      )}
    </div>
  );
}
