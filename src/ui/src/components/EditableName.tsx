import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { type ComponentProps, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useIsPhone } from "../phone/usePhone";
import { ErrorText } from "./ui/ErrorText";
import { IconButton } from "./ui/IconButton";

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
}

const DESKTOP_FIELD =
  "ml-[-9px] min-w-[20ch]! max-w-[calc(100%+9px)] px-[8px]! py-[2px]! [field-sizing:content]";
/** The field over each title: the title's own type, with its text where the title's was and no
 * more height than its line. */
const FIELD = {
  h1: `${DESKTOP_FIELD} my-[-4px] font-heading! leading-[1.12]! text-xl! font-bold! tracking-[-0.015em]`,
  span: `${DESKTOP_FIELD} my-[-6px] text-base! font-semibold!`,
};
const PHONE_FIELD = "w-full min-w-0";

/** The pencil: a finger-friendly square that takes no height of the name's line. */
function RenameButton(button: Omit<ComponentProps<typeof IconButton>, "label">) {
  return (
    <IconButton
      label="Rename"
      title="Rename"
      className="my-[-8px] grid size-[32px] place-items-center self-center"
      {...button}
    >
      <PencilSimpleIcon weight="bold" aria-hidden="true" />
    </IconButton>
  );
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
}: EditableNameProps) {
  const [opened, setOpened] = useState(false);
  const [text, setText] = useState(value);
  const [committed, setCommitted] = useState(value);
  // The browser fires blur after an Escape keydown, so the key handler records
  // what it decided and the blur handler obeys it.
  const reverting = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  const pencil = useRef<HTMLButtonElement>(null);
  const closedByKey = useRef(false);
  const isPhone = useIsPhone();

  if (committed !== value) {
    setCommitted(value);
    setText(value);
    setOpened(false);
  }

  const unnamed = value === "";
  const refused = error !== null && text.trim() === error.name;
  const editing = opened || unnamed || refused;

  useEffect(() => {
    if (editing || !closedByKey.current) return;
    closedByKey.current = false;
    pencil.current?.focus();
  }, [editing]);

  function commit() {
    const trimmed = text.trim();
    if (trimmed === "" || trimmed === value) {
      setText(value);
      setOpened(false);
      return;
    }
    onCommit(trimmed);
  }

  // A heading's own margin, here so that it is the same around the field.
  const below = Title === "h1" && !isPhone ? "mb-2 [.editor-head--actions_&]:mb-0" : "";

  if (!editing) {
    const rename = {
      tabIndex: 0,
      onDoubleClick: () => setOpened(true),
      onKeyDown: (event: KeyboardEvent) => {
        if (event.key === "Enter" || event.key === "F2") setOpened(true);
      },
    };
    if (isPhone) {
      return (
        <Title
          className={titleClassName}
          title="Tap to rename"
          onClick={() => setOpened(true)}
          {...rename}
        >
          {value}
          <span
            className="inline-block size-[14px] ml-[8px] align-[0.05em] bg-ink-45 pencil-mask"
            aria-hidden="true"
          />
        </Title>
      );
    }
    return (
      <div className={`page-head__name flex min-w-0 items-center gap-[6px] ${below}`}>
        <Title className={`${titleClassName} m-0 min-w-0`} {...rename}>
          {value}
        </Title>
        <RenameButton ref={pencil} onClick={() => setOpened(true)} />
      </div>
    );
  }

  return (
    <span className={`page-head__name page-head__name-edit min-w-0 max-w-full ${below}`}>
      <input
        ref={field}
        className={`input ${isPhone ? PHONE_FIELD : FIELD[Title]}`}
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
          closedByKey.current = false;
          if (reverting.current) {
            reverting.current = false;
            return;
          }
          commit();
        }}
        onKeyDown={(event) => {
          closedByKey.current = event.key === "Enter" || event.key === "Escape";
          if (event.key === "Enter") {
            commit();
          } else if (event.key === "Escape") {
            reverting.current = true;
            setText(value);
            setOpened(false);
          }
        }}
      />
      {unnamed && !isPhone && (
        <RenameButton
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => field.current?.focus()}
        />
      )}
      {refused && <ErrorText inline>{error.message}</ErrorText>}
    </span>
  );
}
