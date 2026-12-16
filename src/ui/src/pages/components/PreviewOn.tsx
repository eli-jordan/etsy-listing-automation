import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { EmptyState } from "../../components/ui/EmptyState";
import { ErrorText } from "../../components/ui/ErrorText";
import { Picker } from "../../layers/editor/panel/Picker";
import { usePicker } from "../../layers/editor/panel/usePicker";
import type { PreviewImage } from "./usePreviewImage";

/** The component editor's "Preview on: listing · image ▾". */
export function PreviewOn({ preview }: { preview: PreviewImage }) {
  const { root, anchor, position, close, toggle } = usePicker(480, 330);
  const { listing, images, entry, error } = preview;
  const image = images.find(({ id }) => id === entry);
  return (
    <span ref={root}>
      <button
        ref={anchor}
        type="button"
        className="btn btn-secondary btn-sm max-w-[460px] font-body font-normal"
        aria-expanded={position !== null}
        aria-haspopup="dialog"
        onClick={toggle}
      >
        <span className="flex-none whitespace-nowrap text-ink-faint">Preview on:</span>
        <b className="truncate">
          {image ? `${listing} · ${image.label}` : listing || "No listings yet"}
        </b>
        <CaretDownIcon size={13} className="flex-none" aria-hidden="true" />
      </button>
      {position && (
        <Picker label="Preview on" style={position} onClose={close}>
          <Listings preview={preview} />
          <p className="eyebrow flex-none border-t border-t-divider px-2 pt-3 pb-1">Image</p>
          <div className="flex-none" role="group" aria-label="Images">
            {images.map(({ id, label }) => (
              <Choice
                key={id}
                on={id === entry}
                onPick={() => {
                  preview.choose(id);
                  close();
                }}
              >
                {label}
              </Choice>
            ))}
            {images.length === 0 && <p className="hint p-2">This listing has no mockup images.</p>}
          </div>
          {error && <ErrorText>{error}</ErrorText>}
        </Picker>
      )}
    </span>
  );
}

function Listings({ preview: { listings, listing, look } }: { preview: PreviewImage }) {
  const [query, setQuery] = useState("");
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector("[aria-pressed=true]")?.scrollIntoView({ block: "nearest" });
  }, []);
  const words = query.toLowerCase().split(/\s+/);
  const matches = listings.filter((name) => words.every((word) => name.includes(word)));
  return (
    <>
      <input
        type="search"
        className="editor-font-search"
        aria-label="Search listings"
        placeholder="Search listings"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && matches.length === 1 && matches[0]) look(matches[0]);
        }}
      />
      <div
        ref={list}
        className="editor-font-list max-h-[200px] flex-none"
        role="group"
        aria-label="Listings"
      >
        {matches.map((name) => (
          <Choice key={name} on={name === listing} onPick={() => look(name)}>
            {name}
          </Choice>
        ))}
        {query && matches.length === 0 && <EmptyState>No listing called “{query}”.</EmptyState>}
      </div>
    </>
  );
}

function Choice({
  on,
  onPick,
  children,
}: {
  on: boolean;
  onPick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="menu__item flex items-center justify-between gap-2"
      aria-pressed={on}
      onClick={onPick}
    >
      {children}
      {on && <CheckIcon aria-hidden="true" />}
    </button>
  );
}
