import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useEffect, useRef, useState } from "react";
import {
  createFollowUpFile,
  getFollowUpMessages,
  previewFollowUpMessage,
  saveFollowUpFile,
  type FollowUpFile,
  type FollowUpKind,
  type FollowUpMessages,
  type FollowUpTemplate,
} from "../../api/followUps";
import { CommonCopyPicker } from "../editor/CommonCopyPicker";
import type { WorkspaceSettings } from "../../api/workspaceSettings";
import { mergeChanges, type Changes } from "../admin/settingsChanges";
import { useWorkspaceSettings } from "../admin/useWorkspaceSettings";
import { useIsPhone } from "../../phone/usePhone";
import { type Mode, PlaceholderChips } from "../editor/buyerMessages/MessageDetail";
import { MessageHead, MessageListItem } from "../editor/buyerMessages/MessageParts";
import { FilledBody } from "../editor/buyerMessages/MessagePreview";
import { useFilled } from "../editor/buyerMessages/useFilled";
import { insertAtCaret, pickerItems } from "../editor/buyerMessages/model";
import {
  PANE,
  EDITOR,
  EDITOR_FOOT,
  EDITOR_SPLIT,
  EDITOR_TEXT,
  FILE_PLAIN,
  LINK,
  LIST,
  MUTED,
  PREVIEW,
  PREVIEW_ERROR,
  PREVIEW_HEAD,
  SOURCE,
  SOURCE_LABEL,
  SPLIT,
} from "../editor/buyerMessages/ui";

type Settings = WorkspaceSettings["follow_ups"];
type Key = "shipped" | "delivered" | "review_request";

const KEY: Record<FollowUpKind, Key> = {
  shipped: "shipped",
  delivered: "delivered",
  "review-request": "review_request",
};

const WHEN: Record<FollowUpKind, string> = {
  shipped: "Etsy marks the order shipped",
  delivered: "Printify reports the parcel delivered",
  "review-request": "The buyer's reply to the check-in reads happy",
};

const DETAIL: Record<FollowUpKind, string> = {
  shipped: "Offered with its tracking as soon as Etsy marks the order shipped.",
  delivered: "Offered once Printify reports the parcel delivered.",
  "review-request":
    "Offered when the buyer answers the check-in happily and hasn't left a review. Nobody unhappy is ever asked.",
};

type Template = FollowUpTemplate;

/** The file a message takes its text from: the one `settings.yaml` names, else the shop
 * default, read as the packaged text until it is written. */
function chosen(catalog: FollowUpMessages, settings: Settings, template: Template) {
  const ref = settings[KEY[template.kind]]?.ref ?? template.default_ref;
  const file = catalog.files.find((f) => f.ref === ref);
  return {
    ref,
    file,
    text: file?.text ?? template.default_text,
    revision: file?.revision ?? "absent",
  };
}

/** The three messages: each on or off, when it goes, and its text beside a preview. Every
 * field saves on its own: the switches, the delay and the signature through `settings.yaml`'s
 * `follow_ups` section, each message's text to its file in `common-copy/follow_up_messages/`. */
export function MessagesTab() {
  const state = useWorkspaceSettings();
  const [catalog, setCatalog] = useState<FollowUpMessages | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    getFollowUpMessages()
      .then(setCatalog)
      .catch(() => setError("The messages could not be loaded."));
  }, []);

  // Every field saves under the one `follow_ups` key and the queue keeps only the newest save
  // per key, so each save carries every change since the tab loaded (SettingsPanel's way).
  const held = useRef<{ version: number; changes: Changes }>({ version: -1, changes: {} });
  const save = (changes: Changes) => {
    const since = held.current.version === state.loadedVersion ? held.current.changes : {};
    const merged = mergeChanges(since, changes);
    held.current = { version: state.loadedVersion, changes: merged };
    state.save({ follow_ups: merged });
  };

  if (state.loadError)
    return (
      <p className="app__status" role="alert">
        {state.loadError}
      </p>
    );
  if (error)
    return (
      <p className="app__status" role="alert">
        {error}
      </p>
    );
  if (!state.settings || !catalog) return <p role="status">Loading messages…</p>;
  const settings = state.settings.follow_ups;
  const errors = Object.entries(state.fieldErrors).filter(([key]) => key.startsWith("follow_ups"));
  return (
    <fieldset
      className="m-0 grid min-w-0 gap-4 rounded-none p-0 [background:none] [border:0]"
      disabled={state.locked}
      key={state.loadedVersion}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="inline-flex items-center gap-2 text-[14px] font-semibold">
          <span>Sign messages as</span>
          <input
            type="text"
            className="input"
            defaultValue={settings.signature ?? ""}
            placeholder="Your name"
            onBlur={(event) => {
              const signature = event.target.value.trim() || null;
              if (signature !== (settings.signature ?? null)) save({ signature });
            }}
          />
        </label>
        <SaveState status={state.status} onRetry={state.retry} />
      </div>
      {state.locked && (
        <div className="adm-warn" role="alert">
          <span>
            settings.yaml changed on disk. Nothing was overwritten. Reload, then make your change
            again.
          </span>
          <button type="button" className="btn btn-secondary" onClick={() => void state.reload()}>
            Reload
          </button>
        </div>
      )}
      {errors.map(([key, message]) => (
        <p key={key} className="app__status co-sync-error" role="alert">
          {message}
        </p>
      ))}
      <Messages
        catalog={catalog}
        settings={settings}
        onSave={(kind, changes) => save({ [KEY[kind]]: changes })}
        onFile={(saved) =>
          setCatalog((now) =>
            now
              ? {
                  ...now,
                  files: [...now.files.filter((f) => f.ref !== saved.ref), saved].sort((a, b) =>
                    a.ref.localeCompare(b.ref),
                  ),
                }
              : now,
          )
        }
      />
    </fieldset>
  );
}

const SAVE = "inline-flex items-center gap-[6px]";

const SAVE_TEXT: Partial<Record<string, string>> = { saving: "Saving…", saved: "Saved" };

function SaveState({
  status,
  onRetry,
}: {
  status: ReturnType<typeof useWorkspaceSettings>["status"];
  onRetry: () => void;
}) {
  if (status.kind === "error")
    return (
      <span className={`${SAVE} text-danger`} role="status">
        <WarningIcon aria-hidden="true" /> {status.message}{" "}
        <button type="button" className="btn btn-ghost btn-sm" onClick={onRetry}>
          Retry
        </button>
      </span>
    );
  const text = SAVE_TEXT[status.kind] ?? "";
  return (
    <span className={`${SAVE} text-ink-60 text-[12.5px]`} role="status">
      {text}
    </span>
  );
}

/** The buyer messages tab's layout: the messages in order on the left, the one picked on the
 * right. A phone shows the list first, a message a tap away. */
function Messages({
  catalog,
  settings,
  onSave,
  onFile,
}: {
  catalog: FollowUpMessages;
  settings: Settings;
  onSave: (kind: FollowUpKind, changes: Changes) => void;
  onFile: (saved: FollowUpFile) => void;
}) {
  const isPhone = useIsPhone();
  const [selected, setSelected] = useState<FollowUpKind>("shipped");
  const [phoneDetail, setPhoneDetail] = useState(false);
  const template = catalog.templates.find((t) => t.kind === selected) ?? catalog.templates[0];
  if (!template) return null;
  const detail = (
    <MessagePane
      key={`${template.kind}:${chosen(catalog, settings, template).ref}`}
      template={template}
      settings={settings}
      catalog={catalog}
      onSave={(changes) => onSave(template.kind, changes)}
      onFile={onFile}
      onBack={isPhone ? () => setPhoneDetail(false) : undefined}
    />
  );
  const list = (
    <ol className={LIST} aria-label="Follow-up messages">
      {catalog.templates.map((t, index) => {
        const message = settings[KEY[t.kind]] ?? { send: true };
        return (
          <MessageListItem
            key={t.kind}
            step={index + 1}
            title={t.title}
            edited={chosen(catalog, settings, t).text.trim() !== t.default_text.trim()}
            when={WHEN[t.kind]}
            tag={
              message.send ? (
                <span className="tag tag-accent">On</span>
              ) : (
                <span className="tag tag-neutral">Off</span>
              )
            }
            current={!isPhone && t.kind === selected}
            onChoose={() => {
              setSelected(t.kind);
              setPhoneDetail(true);
            }}
          />
        );
      })}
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

/** One message: on or off, when it goes, and its text, previewed for a sample order or edited
 * beside the preview. */
function MessagePane({
  template,
  settings,
  catalog,
  onSave,
  onFile,
  onBack,
}: {
  template: Template;
  settings: Settings;
  catalog: FollowUpMessages;
  onSave: (changes: Changes) => void;
  onFile: (saved: FollowUpFile) => void;
  onBack: (() => void) | undefined;
}) {
  const { kind, title, default_text: defaultText } = template;
  const message = settings[KEY[kind]] ?? { send: true };
  const source = chosen(catalog, settings, template);
  const [text, setText] = useState(source.text);
  const [fileError, setFileError] = useState("");
  const [send, setSend] = useState(message.send);
  const [mode, setMode] = useState<Mode>("preview");
  const area = useRef<HTMLTextAreaElement>(null);
  const shown = useFilled(previewFollowUpMessage, text, settings.signature);
  const edited = text.trim() !== defaultText.trim();

  const failed = (failure: unknown) =>
    setFileError(failure instanceof Error ? failure.message : "That didn't save.");

  function commit(next: string) {
    if (next === source.text) return;
    setFileError("");
    saveFollowUpFile(source.ref, next, source.revision).then(onFile).catch(failed);
  }

  /** Picking the shop default clears the setting, so a renamed default still applies. */
  const pick = (ref: string | null) => {
    if (ref !== null) onSave({ ref: ref === template.default_ref ? null : ref });
  };
  const newFile = () => {
    setFileError("");
    createFollowUpFile(kind, text)
      .then((made) => {
        onFile(made);
        onSave({ ref: made.ref });
      })
      .catch(failed);
  };

  const preview = (label: string) => (
    <div className={PREVIEW}>
      <div className={PREVIEW_HEAD}>
        <span>{label}</span>
        <span className={MUTED}>A sample order</span>
      </div>
      <FilledBody shown={shown} />
    </div>
  );

  return (
    <div className={PANE}>
      <MessageHead
        title={title}
        edited={edited}
        subtitle={DETAIL[kind]}
        mode={mode}
        onMode={setMode}
        onBack={onBack}
      />

      <div className="flex flex-wrap items-center gap-x-[24px] gap-y-3 grid-cols-[auto_minmax(0,1fr)] phone:grid-cols-[minmax(0,1fr)]">
        <label className="inline-flex cursor-pointer items-center gap-2 text-[13.5px] font-semibold [&_input]:h-[18px] [&_input]:w-[18px] [&_input]:accent-accent">
          <input
            type="checkbox"
            checked={send}
            onChange={(event) => {
              setSend(event.target.checked);
              onSave({ send: event.target.checked });
            }}
          />
          <span>{send ? "Offered on every order" : "Off: never offered"}</span>
        </label>
        {kind === "delivered" && <CheckInDelay settings={settings} onSave={onSave} />}
      </div>

      <div className={SOURCE}>
        <span className={SOURCE_LABEL}>Text from</span>
        <CommonCopyPicker
          value={source.ref}
          items={pickerItems(
            catalog.files,
            template.kind,
            source.ref,
            template.default_ref,
            "Common copy: follow-up messages",
          )}
          onSelect={pick}
          searchLabel="Search common copy"
          listLabel="Message text sources"
          showSummaries
          detailedTrigger
          create={{ label: "New common-copy file from this text", onCreate: newFile }}
        />
      </div>
      {!source.file && source.ref !== template.default_ref && (
        <p className={PREVIEW_ERROR} role="alert">
          {`${source.ref} can't be read, so the default text is used: pick another file.`}
        </p>
      )}

      {mode === "preview" ? (
        preview("As the buyer would read it")
      ) : (
        <div className={EDITOR_SPLIT}>
          <div className={EDITOR}>
            <PlaceholderChips
              order={catalog.placeholders.map((p) => ({ key: p.name, label: p.label }))}
              questions={[]}
              onInsert={(name) =>
                insertAtCaret(area, text, `{${name}}`, (next) => {
                  setText(next);
                  commit(next);
                })
              }
            />
            <textarea
              ref={area}
              className={EDITOR_TEXT}
              aria-label={`${title} text`}
              rows={15}
              value={text}
              onChange={(event) => setText(event.target.value)}
              onBlur={() => commit(text)}
            />
            {fileError && (
              <p className={PREVIEW_ERROR} role="alert">
                {fileError}
              </p>
            )}
            <div className={EDITOR_FOOT}>
              <span className={FILE_PLAIN}>Saved in {source.ref}</span>
              {source.ref !== template.default_ref ? (
                <button
                  type="button"
                  className={`btn btn-ghost ${LINK}`}
                  onClick={() => pick(template.default_ref)}
                >
                  <ArrowCounterClockwiseIcon size={14} /> Use the shop default
                </button>
              ) : (
                edited && (
                  <button
                    type="button"
                    className={`btn btn-ghost ${LINK}`}
                    onClick={() => {
                      setText(defaultText);
                      commit(defaultText);
                    }}
                  >
                    <ArrowCounterClockwiseIcon size={14} /> Reset to the default
                  </button>
                )
              )}
            </div>
          </div>
          {preview("Preview")}
        </div>
      )}
    </div>
  );
}

function CheckInDelay({
  settings,
  onSave,
}: {
  settings: Settings;
  onSave: (changes: Changes) => void;
}) {
  const afterDays = settings.delivered?.after_days ?? 1;
  const [days, setDays] = useState(String(afterDays));
  const value = Number(days);
  const valid = /^\d+$/.test(days) && value >= 0 && value <= 7;
  return (
    <label className="inline-flex flex-wrap items-center gap-[6px] text-[13.5px]">
      <span>Wait</span>
      <input
        type="text"
        inputMode="numeric"
        className="input min-h-[28px] w-[3.2em] px-[8px] py-[2px] text-center"
        aria-label="Days after delivery"
        aria-invalid={!valid}
        value={days}
        onChange={(event) => setDays(event.target.value)}
        onBlur={() => valid && value !== afterDays && onSave({ after_days: value })}
      />
      <span>{`${value === 1 ? "day" : "days"} after delivery, so they've tried it on (0 to 7)`}</span>
    </label>
  );
}
