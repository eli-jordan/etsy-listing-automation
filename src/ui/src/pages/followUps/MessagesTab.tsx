import { Alert } from "../../components/ui/Alert";
import { ErrorText } from "../../components/ui/ErrorText";
import { useCallback, useEffect, useState } from "react";
import {
  getFollowUpMessages,
  previewFollowUpMessage,
  type FollowUpKind,
  type FollowUpMessages,
  type FollowUpTemplate,
} from "../../api/followUps";
import type { WorkspaceSettings } from "../../api/workspaceSettings";
import { SaveState } from "../../components/ui/SaveState";
import { useWorkspaceSettings } from "../admin/useWorkspaceSettings";
import { MessageEditor, MessagePane, type Mode } from "../editor/buyerMessages/MessageEditor";
import { FilledBody } from "../editor/buyerMessages/MessagePreview";
import { useFilled } from "../editor/buyerMessages/useFilled";
import { type MessageFiles, useMessageFiles } from "../editor/buyerMessages/useMessageFiles";
import { pickerItems } from "../editor/buyerMessages/model";
import { MUTED, PREVIEW, PREVIEW_HEAD } from "../editor/buyerMessages/ui";
import { LoadingLine } from "../../components/ui/EmptyState";
import { usePageUsable } from "../../telemetry/usable";

type Changes = Record<string, unknown>;

type Settings = WorkspaceSettings["follow_ups"];
type Key = "ship_by_extended" | "shipped" | "delivered" | "review_request";

const KEY: Record<FollowUpKind, Key> = {
  "ship-by-extended": "ship_by_extended",
  shipped: "shipped",
  delivered: "delivered",
  "review-request": "review_request",
};

const WHEN: Record<FollowUpKind, string> = {
  "ship-by-extended": "You move an order's ship-by date",
  shipped: "Etsy marks the order shipped",
  delivered: "Printify reports the parcel delivered",
  "review-request": "The buyer's reply to the check-in reads happy",
};

const DETAIL: Record<FollowUpKind, string> = {
  "ship-by-extended":
    "Etsy sends it with the new date: the Listings extension fills it into Etsy's Update ship by date dialog.",
  shipped: "Offered with its tracking as soon as Etsy marks the order shipped.",
  delivered: "Offered once Printify reports the parcel delivered.",
  "review-request":
    "Offered when the buyer answers the check-in happily and hasn't left a review. Nobody unhappy is ever asked.",
};

function sendLabel(kind: FollowUpKind, send: boolean): string {
  if (kind === "ship-by-extended")
    return send ? "Sent when you move a date" : "Off: Etsy's own note goes out";
  return send ? "Offered on every order" : "Off: never offered";
}

type Template = FollowUpTemplate;

/** The file a message takes its text from: the one `settings.yaml` names, else the shop
 * default, read as the packaged text until it is written. */
function chosen(files: MessageFiles, settings: Settings, template: Template) {
  const ref = settings[KEY[template.kind]]?.ref ?? template.default_ref;
  return { ref, file: files.files[ref], text: files.textOf(ref, template.default_text) };
}

/** The messages: each on or off, when it goes, and its text beside a preview. Every
 * field saves on its own: the switches, the delay and the signature through `settings.yaml`'s
 * `follow_ups` section, each message's text to its file in `common-copy/follow_up_messages/`. */
export function MessagesTab() {
  const state = useWorkspaceSettings();
  const [catalog, setCatalog] = useState<FollowUpMessages | null>(null);
  const [error, setError] = useState("");
  const [reads, setReads] = useState(0);
  const reread = useCallback(() => setReads((n) => n + 1), []);
  const files = useMessageFiles("follow-ups", reread);
  const { replace } = files;
  usePageUsable(state.settings !== null && catalog !== null);
  useEffect(() => {
    getFollowUpMessages()
      .then((read) => {
        setCatalog(read);
        replace(read.files);
      })
      .catch(() => setError("The messages could not be loaded."));
  }, [reads, replace]);

  const save = (changes: Changes) => state.save({ follow_ups: changes });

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
  if (!state.settings || !catalog) return <LoadingLine>Loading messages…</LoadingLine>;
  const settings = state.settings.follow_ups;
  const errors = Object.entries(state.fieldErrors).filter(([key]) => key.startsWith("follow_ups"));
  return (
    <fieldset
      className="m-0 grid min-w-0 gap-4 rounded-none p-0 [background:none] [border:0]"
      disabled={state.locked}
      key={state.loadedVersion}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="inline-flex items-center gap-2 text-md font-semibold">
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
        <Alert tone="warn">
          <span>
            settings.yaml changed on disk. Nothing was overwritten. Reload, then make your change
            again.
          </span>
          <button type="button" className="btn btn-secondary" onClick={() => void state.reload()}>
            Reload
          </button>
        </Alert>
      )}
      {errors.map(([key, message]) => (
        <ErrorText key={key}>{message}</ErrorText>
      ))}
      <MessageEditor
        label="Follow-up messages"
        entries={catalog.templates.map((t) => ({
          kind: t.kind,
          title: t.title,
          when: WHEN[t.kind],
          edited: chosen(files, settings, t).text.trim() !== t.default_text.trim(),
          tag: (settings[KEY[t.kind]] ?? { send: true }).send ? (
            <span className="tag tag-accent">On</span>
          ) : (
            <span className="tag tag-neutral">Off</span>
          ),
        }))}
        pane={(kind, onBack) => {
          const template = catalog.templates.find((t) => t.kind === kind);
          return (
            template && (
              <FollowUpPane
                key={`${kind}:${chosen(files, settings, template).ref}`}
                template={template}
                settings={settings}
                catalog={catalog}
                files={files}
                onSave={(changes) => save({ [KEY[kind]]: changes })}
                onBack={onBack}
              />
            )
          );
        }}
      />
    </fieldset>
  );
}

/** One follow-up in the shared pane: on or off and when it goes above where its text comes
 * from, the text saved to its common-copy file. */
function FollowUpPane({
  template,
  settings,
  catalog,
  files,
  onSave,
  onBack,
}: {
  template: Template;
  settings: Settings;
  catalog: FollowUpMessages;
  files: MessageFiles;
  onSave: (changes: Changes) => void;
  onBack: (() => void) | undefined;
}) {
  const { kind, title, default_text: defaultText, default_ref: defaultRef } = template;
  const message = settings[KEY[kind]] ?? { send: true };
  const source = chosen(files, settings, template);
  const [send, setSend] = useState(message.send);
  const [mode, setMode] = useState<Mode>("preview");
  const shown = useFilled(previewFollowUpMessage, source.text, settings.signature);
  const edited = source.text.trim() !== defaultText.trim();
  const commit = (next: string) => files.commit(source.ref, next, defaultText);

  /** Picking the shop default clears the setting, so a renamed default still applies. */
  const pick = (ref: string | null) => {
    if (ref !== null) onSave({ ref: ref === defaultRef ? null : ref });
  };
  const toDefault = () => {
    files.edit(source.ref, defaultText);
    commit(defaultText);
  };
  let reset = null;
  if (source.ref !== defaultRef)
    reset = { label: "Use the shop default", onReset: () => pick(defaultRef) };
  else if (edited) reset = { label: "Reset to the default", onReset: toDefault };

  return (
    <MessagePane
      title={title}
      label={title}
      edited={edited}
      subtitle={DETAIL[kind]}
      onBack={onBack}
      mode={mode}
      onMode={setMode}
      settings={
        <div className="flex flex-wrap items-center gap-x-[24px] gap-y-3">
          <label className="inline-flex cursor-pointer items-center gap-2 text-md font-semibold [&_input]:h-[18px] [&_input]:w-[18px] [&_input]:accent-accent">
            <input
              type="checkbox"
              checked={send}
              onChange={(event) => {
                setSend(event.target.checked);
                onSave({ send: event.target.checked });
              }}
            />
            <span>{sendLabel(kind, send)}</span>
          </label>
          {kind === "delivered" && <CheckInDelay settings={settings} onSave={onSave} />}
        </div>
      }
      picker={{
        value: source.ref,
        items: pickerItems(
          Object.values(files.files),
          kind,
          source.ref,
          defaultRef,
          "Common copy: follow-up messages",
        ),
        onSelect: pick,
        onCreate: () =>
          void files.create(kind, source.text).then((made) => made && onSave({ ref: made.ref })),
      }}
      problem={
        !source.file && source.ref !== defaultRef
          ? `${source.ref} can't be read, so the default text is used: pick another file.`
          : null
      }
      message={{
        text: source.text,
        readOnly: false,
        placeholders: {
          order: catalog.placeholders.map((p) => ({ key: p.name, label: p.label })),
          questions: [],
        },
        onEdit: (next) => files.edit(source.ref, next),
        onCommit: commit,
        path: source.ref,
        reset,
        status: files.status,
      }}
      preview={(label) => (
        <div className={PREVIEW}>
          <div className={PREVIEW_HEAD}>
            <span>{label}</span>
            <span className={MUTED}>A sample order</span>
          </div>
          <FilledBody shown={shown} />
        </div>
      )}
    />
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
    <label className="inline-flex flex-wrap items-center gap-[6px] text-md">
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
