import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { CircleNotchIcon } from "@phosphor-icons/react/dist/csr/CircleNotch";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/csr/LockSimple";
import { UsersThreeIcon } from "@phosphor-icons/react/dist/csr/UsersThree";
import { useRef, useState } from "react";
import type {
  ListingBuyerMessages,
  MessageFile,
  MessageKindInfo,
  Placeholder,
} from "../../../api/listingMessages";
import { CommonCopyPicker } from "../CommonCopyPicker";
import { insertAtCaret, isEdited, isShopDefault, pickerItems, WHEN } from "./model";
import { MessageHead } from "./MessageParts";
import { MessagePreview } from "./MessagePreview";
import type { BuyerMessages, SaveState } from "./useBuyerMessages";
import {
  PANE,
  EDITOR,
  EDITOR_FOOT,
  EDITOR_SPLIT,
  EDITOR_TEXT,
  FILE_PATH,
  FILE_PLAIN,
  LINK,
  PREVIEW_ERROR,
  SOURCE,
  SOURCE_LABEL,
} from "./ui";

/** A file other listings share, or the shop default, in Edit. */
const SHARED =
  "flex items-center gap-3 rounded-sm bg-[color-mix(in_srgb,var(--color-warning)_16%,var(--color-bg))] px-3 py-2 text-[13.5px] text-warning-ink phone:flex-wrap [&_.btn]:flex-none [&>span]:flex-1";
const CHIP_BASE =
  "cursor-pointer rounded-pill border border-dashed px-[10px] py-[3px] font-[inherit] text-[12px] leading-[inherit] [font-weight:inherit]";
const CHIP = `${CHIP_BASE} border-[color-mix(in_srgb,var(--color-accent)_55%,transparent)] text-accent-800 [background:color-mix(in_srgb,var(--color-accent)_8%,transparent)] hover:[background:color-mix(in_srgb,var(--color-accent)_18%,transparent)]`;
const CHIP_QUESTION = `${CHIP_BASE} border-[color-mix(in_srgb,var(--color-accent-2)_70%,transparent)] text-accent-2-800 [background:var(--color-accent-2-100)] hover:[background:var(--color-accent-2-200)]`;
const CHIPS_LABEL = "mr-[2px] text-[12.5px] font-semibold text-ink-60";
const SAVE = "ml-auto inline-flex items-center gap-[5px] text-[12.5px] font-semibold";

const OWN_TEXT = {
  title: "Written for this listing",
  summary: "Starts from the current text. Other listings keep theirs.",
  meta: "Saved with this listing only",
};

export type Mode = "preview" | "edit";

/** One message: where its text comes from, the text (Preview or Edit), and its placeholders. */
export function MessageDetail({
  listing,
  info,
  data,
  messages,
  onBack,
}: {
  listing: string;
  info: MessageKindInfo;
  data: ListingBuyerMessages;
  messages: BuyerMessages;
  onBack: (() => void) | undefined;
}) {
  const [mode, setMode] = useState<Mode>("preview");
  const [sample, setSample] = useState<string | null>(data.samples[0]?.id ?? null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const kind = info.kind;
  const source = messages.source(kind);
  const file = source.kind === "file" ? messages.files[source.ref] : undefined;
  const text = messages.textOf(kind);
  const edited = isEdited(file, text);
  const sharedWith = file ? messages.usage(file) : 0;
  const locked = isShopDefault(file);

  const forThisListing = () => {
    messages.pick(kind, null);
    setMode("edit");
  };
  const preview = (label: string) => (
    <MessagePreview
      listing={listing}
      kind={kind}
      text={text}
      label={label}
      samples={data.samples}
      sample={sample}
      onSample={setSample}
    />
  );

  return (
    <div className={PANE}>
      <MessageHead
        title={info.title}
        edited={edited}
        subtitle={`Drafted when ${lowerFirst(WHEN[kind])}`}
        mode={mode}
        onMode={setMode}
        onBack={onBack}
      />

      <div className={SOURCE}>
        <span className={SOURCE_LABEL}>Text from</span>
        <CommonCopyPicker
          value={source.kind === "file" ? source.ref : null}
          items={pickerItems(
            Object.values(messages.files),
            kind,
            source.kind === "file" ? source.ref : null,
            info.default_ref,
          )}
          own={OWN_TEXT}
          onSelect={(ref) => {
            if (ref === null) forThisListing();
            else messages.pick(kind, ref);
          }}
          searchLabel="Search common copy"
          listLabel="Message text sources"
          showSummaries
          detailedTrigger
          create={{
            label: "New common-copy file from this text",
            onCreate: () => {
              void messages.newFile(kind).then((made) => made && setMode("edit"));
            },
          }}
        />
      </div>

      {source.kind === "file" && !file && (
        <p className={PREVIEW_ERROR} role="alert">
          {`${source.ref} can't be read: pick another source, or write the text for this listing.`}
        </p>
      )}

      {mode === "edit" && file && locked && (
        <div className={SHARED} role="note">
          <LockSimpleIcon size={18} />
          <span>{`${file.title} is the shop default, so it can't be edited here. Advanced users can edit ${file.ref} in the workspace.`}</span>
          <button type="button" className="btn btn-secondary" onClick={forThisListing}>
            Edit for this listing only
          </button>
        </div>
      )}

      {mode === "edit" && file && !locked && sharedWith > 1 && (
        <div className={SHARED} role="note">
          <UsersThreeIcon size={18} />
          <span>{`${sharedWith} custom listings use ${file.title}. Editing it changes their messages too.`}</span>
          <button type="button" className="btn btn-secondary" onClick={forThisListing}>
            Edit for this listing only
          </button>
        </div>
      )}

      {mode === "preview" ? (
        preview("As the buyer would read it")
      ) : (
        <div className={EDITOR_SPLIT}>
          <div className={EDITOR}>
            {!locked && (
              <PlaceholderChips
                order={data.placeholders.order}
                questions={data.placeholders.questions}
                onInsert={(key) =>
                  insertAtCaret(textarea, text, `{${key}}`, (next) => {
                    messages.editText(kind, next);
                    messages.finishText(kind, next);
                  })
                }
              />
            )}
            <textarea
              ref={textarea}
              className={EDITOR_TEXT}
              aria-label={`${info.title} text`}
              rows={15}
              value={text}
              readOnly={locked}
              onChange={(event) => messages.editText(kind, event.target.value)}
              onBlur={() => {
                if (!locked) messages.finishText(kind);
              }}
            />
            <EditorFoot
              file={file}
              save={messages.save}
              onUseDefault={() => messages.useDefault(kind)}
            />
          </div>
          {preview("Preview")}
        </div>
      )}
    </div>
  );
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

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

function EditorFoot({
  file,
  save,
  onUseDefault,
}: {
  file: MessageFile | undefined;
  save: SaveState;
  onUseDefault: () => void;
}) {
  return (
    <div className={EDITOR_FOOT}>
      {file ? (
        <span className={FILE_PATH}>{file.ref}</span>
      ) : (
        <>
          <span className={FILE_PLAIN}>Saved with this listing</span>
          <button type="button" className={`btn btn-ghost ${LINK}`} onClick={onUseDefault}>
            <ArrowCounterClockwiseIcon size={14} /> Use the shop default
          </button>
        </>
      )}
      <SaveTag state={save} />
    </div>
  );
}

function SaveTag({ state }: { state: SaveState }) {
  switch (state.kind) {
    case "saving":
      return (
        <span className={`${SAVE} whitespace-nowrap text-ink-60`} role="status">
          <CircleNotchIcon
            size={14}
            className="animate-[bm-spin_0.9s_linear_infinite] motion-reduce:animate-none"
          />{" "}
          Saving…
        </span>
      );
    case "saved":
      return (
        <span className={`${SAVE} whitespace-nowrap text-accent-2-700`} role="status">
          <CheckCircleIcon size={14} /> Saved
        </span>
      );
    case "unsaved":
      return (
        <span className={`${SAVE} whitespace-nowrap text-ink-60`} role="status">
          Saves when you leave the text
        </span>
      );
    case "error":
      return (
        <span
          className={`${SAVE} whitespace-normal text-danger [overflow-wrap:anywhere]`}
          role="alert"
        >
          {state.message}
        </span>
      );
    default:
      return <span role="status" />;
  }
}
