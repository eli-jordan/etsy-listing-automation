import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { ErrorText } from "../../../components/ui/ErrorText";
import { type ReactNode, useRef, useState } from "react";
import { SaveState, type SaveStatus } from "../../../components/ui/SaveState";
import { useIsPhone } from "../../../phone/usePhone";
import { CommonCopyPicker, type CopyItem } from "../CommonCopyPicker";
import { MessageHead, MessageListItem } from "./MessageParts";
import { insertAtCaret } from "./model";
import {
  EDITOR,
  EDITOR_FOOT,
  EDITOR_SPLIT,
  EDITOR_TEXT,
  FILE_PATH,
  FILE_PLAIN,
  LINK,
  LIST,
  PANE,
  PHONE_LIST,
  PHONE_PANE,
  SOURCE,
  SOURCE_LABEL,
  SPLIT,
} from "./ui";

export type Mode = "preview" | "edit";

export interface Placeholder {
  key: string;
  label: string;
}

/** One message in the list. */
export interface MessageEntry<K extends string> {
  kind: K;
  title: string;
  when: string;
  edited: boolean;
  tag: ReactNode;
}

/**
 * The messages in order on the left, the one picked on the right; a phone shows the list
 * first, a message a tap away. The Orders page's follow-up messages and a custom listing's
 * buyer messages both edit their messages here.
 */
export function MessageEditor<K extends string>({
  label,
  entries,
  initial,
  pane,
  onChoose,
}: {
  label: string;
  entries: MessageEntry<K>[];
  /** The message open first; the first in the list when not given. */
  initial?: K;
  pane: (kind: K, onBack: (() => void) | undefined) => ReactNode;
  onChoose?: (kind: K) => void;
}) {
  const isPhone = useIsPhone();
  const [selected, setSelected] = useState(initial ?? entries[0]?.kind);
  const [phoneDetail, setPhoneDetail] = useState(false);
  const current = entries.find((e) => e.kind === selected) ?? entries[0];
  if (current === undefined) return null;
  const detail = pane(current.kind, isPhone ? () => setPhoneDetail(false) : undefined);
  const list = (
    <ol className={isPhone ? PHONE_LIST : LIST} aria-label={label}>
      {entries.map((entry, index) => (
        <MessageListItem
          key={entry.kind}
          step={index + 1}
          title={entry.title}
          edited={entry.edited}
          when={entry.when}
          tag={entry.tag}
          current={!isPhone && entry.kind === current.kind}
          onChoose={() => {
            setSelected(entry.kind);
            onChoose?.(entry.kind);
            setPhoneDetail(true);
          }}
        />
      ))}
    </ol>
  );
  if (isPhone) return <div>{phoneDetail ? detail : list}</div>;
  return (
    <div className={SPLIT}>
      {list}
      {detail}
    </div>
  );
}

/** Where a message's text comes from: the common-copy picker's choices and what it does. */
export interface SourcePicker {
  value: string | null;
  items: CopyItem[];
  own?: { title: string; summary: string; meta: string };
  onSelect: (ref: string | null) => void;
  onCreate: () => void;
}

/** The text and what the seller can do with it. `foot.path` is the file it saves to (null:
 * saved with the listing), `foot.reset` the way back to the default. */
export interface MessageText {
  text: string;
  readOnly: boolean;
  placeholders: { order: readonly Placeholder[]; questions: readonly Placeholder[] };
  onEdit: (text: string) => void;
  onCommit: (text: string) => void;
  path: string | null;
  reset: { label: string; onReset: () => void } | null;
  status: SaveStatus;
}

/** One message: its head, what else it has (`settings`), where its text comes from, notices
 * about that source, and the text, previewed or edited beside its preview. */
export function MessagePane({
  title,
  label,
  edited,
  subtitle,
  onBack,
  mode,
  onMode,
  settings,
  picker,
  problem,
  notice,
  message,
  preview,
}: {
  title: string;
  label: string;
  edited: boolean;
  subtitle: string;
  onBack: (() => void) | undefined;
  mode: Mode;
  onMode: (mode: Mode) => void;
  settings?: ReactNode;
  picker: SourcePicker;
  problem: string | null;
  notice?: ReactNode;
  message: MessageText;
  preview: (label: string) => ReactNode;
}) {
  const isPhone = useIsPhone();
  return (
    <div className={isPhone ? PHONE_PANE : PANE}>
      <MessageHead
        title={title}
        edited={edited}
        subtitle={subtitle}
        mode={mode}
        onMode={onMode}
        onBack={onBack}
      />
      {settings}
      <div className={SOURCE}>
        <span className={SOURCE_LABEL}>Text from</span>
        <CommonCopyPicker
          value={picker.value}
          items={picker.items}
          {...(picker.own ? { own: picker.own } : {})}
          onSelect={picker.onSelect}
          searchLabel="Search common copy"
          listLabel="Message text sources"
          showSummaries
          detailedTrigger
          create={{ label: "New common-copy file from this text", onCreate: picker.onCreate }}
        />
      </div>
      {problem && <ErrorText>{problem}</ErrorText>}
      {mode === "edit" && notice}
      {mode === "preview" ? (
        preview("As the buyer would read it")
      ) : (
        <div className={EDITOR_SPLIT}>
          <TextEditor label={label} message={message} />
          {preview("Preview")}
        </div>
      )}
    </div>
  );
}

function TextEditor({ label, message }: { label: string; message: MessageText }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const { text, readOnly, placeholders, onEdit, onCommit, path, reset, status } = message;
  return (
    <div className={EDITOR}>
      {!readOnly && (
        <PlaceholderChips
          {...placeholders}
          onInsert={(key) =>
            insertAtCaret(area, text, `{${key}}`, (next) => {
              onEdit(next);
              onCommit(next);
            })
          }
        />
      )}
      <textarea
        ref={area}
        className={EDITOR_TEXT}
        aria-label={`${label} text`}
        rows={15}
        value={text}
        readOnly={readOnly}
        onChange={(event) => onEdit(event.target.value)}
        onBlur={() => {
          if (!readOnly) onCommit(text);
        }}
      />
      <div className={EDITOR_FOOT}>
        {path === null ? (
          <span className={FILE_PLAIN}>Saved with this listing</span>
        ) : (
          <span className={FILE_PATH}>{path}</span>
        )}
        {reset && (
          <button type="button" className={`btn btn-ghost ${LINK}`} onClick={reset.onReset}>
            <ArrowCounterClockwiseIcon size={14} /> {reset.label}
          </button>
        )}
        <span className="ml-auto inline-flex min-w-0 flex-wrap items-center gap-2">
          <SaveState status={status} />
        </span>
      </div>
    </div>
  );
}

const CHIP_BASE =
  "cursor-pointer rounded-pill border border-dashed px-[10px] py-[3px] font-[inherit] text-sm leading-[inherit] [font-weight:inherit]";
const CHIP = `${CHIP_BASE} border-[color-mix(in_srgb,var(--color-accent)_55%,transparent)] text-accent-800 [background:color-mix(in_srgb,var(--color-accent)_8%,transparent)] hover:[background:color-mix(in_srgb,var(--color-accent)_18%,transparent)]`;
const CHIP_QUESTION = `${CHIP_BASE} border-[color-mix(in_srgb,var(--color-accent-2)_70%,transparent)] text-accent-2-800 [background:var(--color-accent-2-100)] hover:[background:var(--color-accent-2-200)]`;
const CHIPS_LABEL = "mr-[2px] text-sm font-semibold text-ink-soft";

export function PlaceholderChips({
  order,
  questions,
  onInsert,
}: {
  order: readonly Placeholder[];
  questions: readonly Placeholder[];
  onInsert: (key: string) => void;
}) {
  const chip = (p: Placeholder, question: boolean) => (
    <button
      key={p.key}
      type="button"
      className={question ? CHIP_QUESTION : CHIP}
      title={`{${p.key}}`}
      onClick={() => onInsert(p.key)}
    >
      {p.label}
    </button>
  );
  return (
    <div
      className="flex flex-wrap items-center gap-[6px]"
      role="group"
      aria-label="Insert a placeholder"
    >
      <span className={CHIPS_LABEL}>Order</span>
      {order.map((p) => chip(p, false))}
      {questions.length > 0 && (
        <span className={`${CHIPS_LABEL} mt-[4px] basis-full`}>This listing's questions</span>
      )}
      {questions.map((p) => chip(p, true))}
    </div>
  );
}
