import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { CircleNotchIcon } from "@phosphor-icons/react/dist/csr/CircleNotch";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/csr/LockSimple";
import { UsersThreeIcon } from "@phosphor-icons/react/dist/csr/UsersThree";
import { type RefObject, useRef, useState } from "react";
import type {
  ListingBuyerMessages,
  MessageFile,
  MessageKindInfo,
  Placeholder,
} from "../../../api/listingMessages";
import { CommonCopyPicker } from "../CommonCopyPicker";
import { isEdited, isShopDefault, pickerItems, WHEN } from "./model";
import { MessagePreview } from "./MessagePreview";
import type { BuyerMessages, SaveState } from "./useBuyerMessages";

const OWN_TEXT = {
  title: "Written for this listing",
  summary: "Starts from the current text. Other listings keep theirs.",
  meta: "Saved with this listing only",
};

type Mode = "preview" | "edit";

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
    <div className="bm-detail">
      {onBack && (
        <button type="button" className="btn btn-ghost bm-link" onClick={onBack}>
          <CaretLeftIcon size={14} /> All messages
        </button>
      )}
      <div className="bm-detail__head">
        <div>
          <h3 className="bm-detail__title">
            {info.title} {edited && <span className="bm-edited">Edited</span>}
          </h3>
          <span className="bm-muted">{`Drafted when ${lowerFirst(WHEN[kind])}`}</span>
        </div>
        <ModeSwitch mode={mode} onMode={setMode} />
      </div>

      <div className="bm-source">
        <span className="bm-source__label">Text from</span>
        <CommonCopyPicker
          value={source.kind === "file" ? source.ref : null}
          items={pickerItems(
            Object.values(messages.files),
            kind,
            source.kind === "file" ? source.ref : null,
            info.default_ref,
            messages.usage,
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
        <p className="bm-preview__error" role="alert">
          {`${source.ref} can't be read: pick another source, or write the text for this listing.`}
        </p>
      )}

      {mode === "edit" && file && locked && (
        <div className="bm-shared" role="note">
          <LockSimpleIcon size={18} />
          <span>{`${file.title} is the shop default, so it can't be edited here. Advanced users can edit ${file.ref} in the workspace.`}</span>
          <button type="button" className="btn btn-secondary" onClick={forThisListing}>
            Edit for this listing only
          </button>
        </div>
      )}

      {mode === "edit" && file && !locked && sharedWith > 1 && (
        <div className="bm-shared" role="note">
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
        <div className="bm-split">
          <div className="bm-editor">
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
              className="input bm-editor__text"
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

function insertAtCaret(
  textarea: RefObject<HTMLTextAreaElement | null>,
  text: string,
  token: string,
  onText: (next: string) => void,
) {
  const el = textarea.current;
  const start = el?.selectionStart ?? text.length;
  const end = el?.selectionEnd ?? start;
  onText(text.slice(0, start) + token + text.slice(end));
  requestAnimationFrame(() => {
    el?.focus();
    el?.setSelectionRange(start + token.length, start + token.length);
  });
}

function ModeSwitch({ mode, onMode }: { mode: Mode; onMode: (mode: Mode) => void }) {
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

function PlaceholderChips({
  order,
  questions,
  onInsert,
}: {
  order: Placeholder[];
  questions: Placeholder[];
  onInsert: (key: string) => void;
}) {
  const chip = (p: Placeholder, question: boolean) => (
    <button
      key={p.key}
      type="button"
      className={question ? "bm-chip bm-chip--question" : "bm-chip"}
      title={`{${p.key}}`}
      onClick={() => onInsert(p.key)}
    >
      {p.label}
    </button>
  );
  return (
    <div className="bm-chips" role="group" aria-label="Insert a placeholder">
      <span className="bm-chips__label">Order</span>
      {order.map((p) => chip(p, false))}
      {questions.length > 0 && (
        <span className="bm-chips__label bm-chips__label--break">This listing's questions</span>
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
    <div className="bm-editor__foot">
      {file ? (
        <span className="bm-file">{file.ref}</span>
      ) : (
        <>
          <span className="bm-file bm-file--plain">Saved with this listing</span>
          <button type="button" className="btn btn-ghost bm-link" onClick={onUseDefault}>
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
        <span className="bm-save bm-save--saving" role="status">
          <CircleNotchIcon size={14} className="bm-spin" /> Saving…
        </span>
      );
    case "saved":
      return (
        <span className="bm-save bm-save--ok" role="status">
          <CheckCircleIcon size={14} /> Saved
        </span>
      );
    case "unsaved":
      return (
        <span className="bm-save bm-save--saving" role="status">
          Saves when you leave the text
        </span>
      );
    case "error":
      return (
        <span className="bm-save bm-save--error" role="alert">
          {state.message}
        </span>
      );
    default:
      return <span role="status" />;
  }
}
