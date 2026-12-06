import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useEffect, useRef, useState } from "react";
import {
  createFollowUpFile,
  getFollowUpMessages,
  saveFollowUpFile,
  type FollowUpFile,
  type FollowUpKind,
  type FollowUpMessages,
  type FollowUpTemplate,
} from "../../api/followUps";
import { CommonCopyPicker, type CopyItem } from "../editor/CommonCopyPicker";
import type { WorkspaceSettings } from "../../api/workspaceSettings";
import { mergeChanges, type Changes } from "../admin/settingsChanges";
import { useWorkspaceSettings } from "../admin/useWorkspaceSettings";
import { useIsPhone } from "../../phone/usePhone";
import { type Mode, PlaceholderChips } from "../editor/buyerMessages/MessageDetail";
import { MessageHead, MessageListItem } from "../editor/buyerMessages/MessageParts";
import { FilledText } from "../editor/buyerMessages/MessagePreview";
import { insertAtCaret } from "../editor/buyerMessages/model";
import { fillLines, unknownPlaceholders } from "./followUpText";
import "../editor/buyerMessages/buyerMessages.css";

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

function pickerItems(files: FollowUpFile[], template: Template, current: string): CopyItem[] {
  return files
    .filter((f) => f.kinds.includes(template.kind) || f.ref === current)
    .map((f) => ({
      ref: f.ref,
      title: f.title,
      summary: f.summary,
      group: "Common copy: follow-up messages",
      ...(f.ref === template.default_ref ? { tag: "Shop default" } : {}),
    }));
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
    <fieldset className="fu-messages" disabled={state.locked} key={state.loadedVersion}>
      <div className="fu-messages__top">
        <label className="fu-signature">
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
      <span className="fu-save fu-save--error" role="status">
        <WarningIcon aria-hidden="true" /> {status.message}{" "}
        <button type="button" className="btn btn-ghost btn-sm" onClick={onRetry}>
          Retry
        </button>
      </span>
    );
  const text = SAVE_TEXT[status.kind] ?? "";
  return (
    <span className="fu-save co-muted co-small" role="status">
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
    <ol className="bm-list" aria-label="Follow-up messages">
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
  if (isPhone) return <div className="bm">{phoneDetail ? detail : list}</div>;
  return (
    <div className="bm bm--split">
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
  const known = catalog.placeholders.map((p) => p.name);
  const unknown = unknownPlaceholders(text, known);
  const edited = text.trim() !== defaultText.trim();

  const failed = (failure: unknown) =>
    setFileError(failure instanceof Error ? failure.message : "That didn't save.");

  function commit(next: string) {
    if (unknownPlaceholders(next, known).length || next === source.text) return;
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
    <div className="bm-preview">
      <div className="bm-preview__head">
        <span>{label}</span>
        <span className="bm-muted">A sample order</span>
      </div>
      <FilledText
        filled={fillLines(text, { ...catalog.sample, signature: settings.signature ?? null })}
      />
    </div>
  );

  return (
    <div className="bm-detail">
      <MessageHead
        title={title}
        edited={edited}
        subtitle={DETAIL[kind]}
        mode={mode}
        onMode={setMode}
        onBack={onBack}
      />

      <div className="bm-source fu-when">
        <label className="fu-switch">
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

      <div className="bm-source">
        <span className="bm-source__label">Text from</span>
        <CommonCopyPicker
          value={source.ref}
          items={pickerItems(catalog.files, template, source.ref)}
          onSelect={pick}
          searchLabel="Search common copy"
          listLabel="Message text sources"
          showSummaries
          detailedTrigger
          create={{ label: "New common-copy file from this text", onCreate: newFile }}
        />
      </div>
      {!source.file && source.ref !== template.default_ref && (
        <p className="bm-preview__error" role="alert">
          {`${source.ref} can't be read, so the default text is used: pick another file.`}
        </p>
      )}

      {mode === "preview" ? (
        preview("As the buyer would read it")
      ) : (
        <div className="bm-split">
          <div className="bm-editor">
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
              className="input bm-editor__text"
              aria-label={`${title} text`}
              rows={15}
              value={text}
              onChange={(event) => setText(event.target.value)}
              onBlur={() => commit(text)}
            />
            {unknown.length > 0 && (
              <p className="bm-preview__error" role="alert">
                {unknown.map((name) => `{${name}}`).join(", ")} isn't something the app can fill. It
                won't save until it's fixed.
              </p>
            )}
            {fileError && (
              <p className="bm-preview__error" role="alert">
                {fileError}
              </p>
            )}
            <div className="bm-editor__foot">
              <span className="bm-file bm-file--plain">Saved in {source.ref}</span>
              {source.ref !== template.default_ref ? (
                <button
                  type="button"
                  className="btn btn-ghost bm-link"
                  onClick={() => pick(template.default_ref)}
                >
                  <ArrowCounterClockwiseIcon size={14} /> Use the shop default
                </button>
              ) : (
                edited && (
                  <button
                    type="button"
                    className="btn btn-ghost bm-link"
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
    <label className="fu-days">
      <span>Wait</span>
      <input
        type="text"
        inputMode="numeric"
        className="input fu-days__input"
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
