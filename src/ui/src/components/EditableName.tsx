import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { proto } from "../proto/flags";
import { useRef, useState } from "react";
import { useIsPhone } from "../phone/usePhone";
import { ErrorText } from "./ui/ErrorText";

export interface NameRefusal {
  name: string;
  message: string;
}

export interface EditableNameProps {
  /** `""` for a listing that has never been named. */
  value: string;
  onCommit: (next: string) => void;
  error?: NameRefusal | null;
  busy?: boolean;
  placeholder?: string;
  label?: string;
  onDraftChange?: (text: string) => void;
  as?: "h1" | "span";
  titleClassName?: string;
  inputClassName?: string;
}

export function EditableName({
  value,
  onCommit,
  error = null,
  busy = false,
  placeholder = "Name this listing…",
  label = "Listing name",
  onDraftChange,
  as: Title = "h1",
  titleClassName = "page-head__title",
  inputClassName = "text-xl font-bold py-[2px] px-[10px] min-w-[20ch] phone:w-full phone:min-w-0 phone:text-lg",
}: EditableNameProps) {
  const [opened, setOpened] = useState(false);
  const [text, setText] = useState(value);
  const [committed, setCommitted] = useState(value);
  // The browser fires blur after an Escape keydown, so the key handler records
  // what it decided and the blur handler obeys it.
  const reverting = useRef(false);
  const isPhone = useIsPhone();

  if (committed !== value) {
    setCommitted(value);
    setText(value);
    setOpened(false);
  }

  const unnamed = value === "";
  const refused = error !== null && text.trim() === error.name;
  const editing = opened || unnamed || refused;

  function commit() {
    const trimmed = text.trim();
    if (trimmed === "" || trimmed === value) {
      setText(value);
      setOpened(false);
      return;
    }
    onCommit(trimmed);
  }

  if (!editing) {
    return (
      <Title
        className={titleClassName}
        title={isPhone ? "Tap to rename" : "Double-click to rename"}
        tabIndex={0}
        onDoubleClick={() => setOpened(true)}
        onClick={isPhone ? () => setOpened(true) : undefined}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === "F2") setOpened(true);
        }}
      >
        {value}
        {!isPhone && proto("rename") && (
          <button
            type="button"
            className="px-pencil"
            aria-label="Rename"
            title="Rename"
            onClick={() => setOpened(true)}
          >
            <PencilSimpleIcon weight="bold" />
          </button>
        )}
        {isPhone && (
          <span
            className="inline-block size-[14px] ml-[8px] align-[0.05em] bg-ink-45 pencil-mask"
            aria-hidden="true"
          />
        )}
      </Title>
    );
  }

  return (
    <span className="page-head__name-edit">
      <input
        className={`input ${inputClassName}`}
        type="text"
        aria-label={label}
        placeholder={placeholder}
        autoFocus
        readOnly={busy}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          onDraftChange?.(event.target.value);
        }}
        onBlur={() => {
          if (reverting.current) {
            reverting.current = false;
            return;
          }
          commit();
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            commit();
          } else if (event.key === "Escape") {
            reverting.current = true;
            setText(value);
            setOpened(false);
          }
        }}
      />
      {refused && <ErrorText inline>{error.message}</ErrorText>}
    </span>
  );
}
