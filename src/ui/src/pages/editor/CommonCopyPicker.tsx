import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { FileTextIcon } from "@phosphor-icons/react/dist/csr/FileText";
import { PencilSimpleLineIcon } from "@phosphor-icons/react/dist/csr/PencilSimpleLine";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { type RefObject, useEffect, useRef, useState } from "react";
import { useIsPhone } from "../../phone/usePhone";

/** One `common-copy/*.md` file the picker offers. */
export interface CopyItem {
  ref: string;
  title: string;
  summary?: string | null;
  /** The heading it sits under; items arrive in order, grouped. */
  group?: string;
  /** A short tag after the title, such as "Shop default". */
  tag?: string;
}

/** The choice that is no file: text kept with the listing itself. */
export interface OwnText {
  title: string;
  /** Under the title in the menu. */
  summary?: string;
  /** Beside the title on the trigger. */
  meta?: string;
}

/**
 * Text written for this listing, or a `common-copy/` file found by search: the Description
 * tab's body source, each buyer message's "Text from" and each follow-up's. `value` is the
 * chosen file's ref, `null` for the listing's own text. Without `own` only files are offered.
 */
export function CommonCopyPicker({
  id,
  value,
  items,
  own,
  onSelect,
  searchLabel,
  listLabel,
  showSummaries = false,
  detailedTrigger = false,
  create,
  startOpen = false,
}: {
  id?: string;
  value: string | null;
  items: CopyItem[];
  own?: OwnText;
  onSelect: (value: string | null) => void;
  searchLabel: string;
  listLabel: string;
  showSummaries?: boolean;
  /** The trigger shows an icon and the file's path, not only its title, and the menu checks
   * the chosen item. */
  detailedTrigger?: boolean;
  /** A last action under the list, such as making a new file from the current text. */
  create?: { label: string; onCreate: () => void };
  startOpen?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  const phone = useIsPhone();
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const term = query.trim().toLowerCase();
  const matches = items.filter((item) =>
    [item.title, item.summary ?? "", item.ref].some((text) => text.toLowerCase().includes(term)),
  );

  useClickAway(open, root, () => setOpen(false));

  // The menu's scroll-margin keeps this clear of the phone's tab bar.
  useEffect(() => {
    if (open && phone) menu.current?.scrollIntoView({ block: "nearest" });
  }, [open, phone]);

  function close() {
    setOpen(false);
    setQuery("");
    trigger.current?.focus();
  }

  function choose(next: string | null) {
    onSelect(next);
    close();
  }

  const selected = items.find((item) => item.ref === value);
  return (
    <div className={detailedTrigger ? "relative bm-picker" : "relative"} ref={root}>
      <button
        id={id}
        ref={trigger}
        className="input description-source-picker__trigger"
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setQuery("");
          setOpen(!open);
        }}
      >
        <TriggerLabel value={value} selected={selected} own={own} detailed={detailedTrigger} />
        <span
          aria-hidden="true"
          className="size-[7px] flex-none [border-right:1.5px_solid_currentColor] [border-bottom:1.5px_solid_currentColor] [transform:rotate(45deg)_translateY(-2px)]"
        />
      </button>
      {open && (
        <div className="description-source-picker__menu" ref={menu}>
          <input
            className="input"
            type="search"
            // A phone's keyboard would cover the options it is there to narrow.
            autoFocus={!phone}
            aria-label={searchLabel}
            placeholder="Search common copy..."
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") close();
              if (event.key === "Enter" && matches.length === 1 && matches[0]) {
                event.preventDefault();
                choose(matches[0].ref);
              }
            }}
          />
          <div role="listbox" aria-label={listLabel}>
            {own && (
              <button
                type="button"
                role="option"
                aria-selected={value === null}
                className="bm-opt"
                onClick={() => choose(null)}
              >
                <span className="bm-opt__top">
                  {detailedTrigger ? <strong>{own.title}</strong> : own.title}
                  {detailedTrigger && value === null && <CheckIcon size={14} />}
                </span>
                {own.summary && <span className="bm-opt__summary">{own.summary}</span>}
              </button>
            )}
            {matches.map((item, index) => (
              <Option
                key={item.ref}
                item={item}
                heading={item.group !== undefined && item.group !== matches[index - 1]?.group}
                selected={value === item.ref}
                checked={detailedTrigger && value === item.ref}
                showSummary={showSummaries}
                onChoose={() => choose(item.ref)}
              />
            ))}
            {matches.length === 0 && <p>No matching common copy</p>}
          </div>
          {create && (
            <button
              type="button"
              className="bm-new"
              onClick={() => {
                create.onCreate();
                close();
              }}
            >
              <PlusIcon size={14} /> {create.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function useClickAway(open: boolean, root: RefObject<HTMLElement | null>, onAway: () => void) {
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) onAway();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, root, onAway]);
}

function TriggerLabel({
  value,
  selected,
  own,
  detailed,
}: {
  value: string | null;
  selected: CopyItem | undefined;
  own: OwnText | undefined;
  detailed: boolean;
}) {
  const title = value === null ? (own?.title ?? "") : (selected?.title ?? value);
  if (!detailed) return <span>{title}</span>;
  const meta = value === null ? own?.meta : value;
  return (
    <>
      {value === null ? <PencilSimpleLineIcon size={16} /> : <FileTextIcon size={16} />}
      <span className="bm-picker__label">
        <strong>{title}</strong> {meta && <span className="bm-picker__meta">{meta}</span>}
      </span>
    </>
  );
}

function Option({
  item,
  heading,
  selected,
  checked,
  showSummary,
  onChoose,
}: {
  item: CopyItem;
  heading: boolean;
  selected: boolean;
  checked: boolean;
  showSummary: boolean;
  onChoose: () => void;
}) {
  const pathId = `copy-path-${item.ref.replace(/[^a-z0-9]+/gi, "-")}`;
  return (
    <>
      {heading && <span className="bm-group">{item.group}</span>}
      <button
        type="button"
        role="option"
        aria-selected={selected}
        aria-label={item.title}
        aria-describedby={pathId}
        className="bm-opt"
        onClick={onChoose}
      >
        <span className="bm-opt__top">
          <strong>{item.title}</strong>
          {item.tag && <span className="tag tag-neutral">{item.tag}</span>}
          {checked && <CheckIcon size={14} />}
        </span>
        {showSummary && item.summary && <span className="bm-opt__summary">{item.summary}</span>}
        <span id={pathId} className="description-source-picker__path">
          {item.ref}
        </span>
      </button>
    </>
  );
}
