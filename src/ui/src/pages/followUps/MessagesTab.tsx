import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useEffect, useRef, useState } from "react";
import { getFollowUpMessages, type FollowUpKind, type FollowUpMessages } from "../../api/followUps";
import type { WorkspaceSettings } from "../../api/workspaceSettings";
import { mergeChanges, type Changes } from "../admin/settingsChanges";
import { useWorkspaceSettings } from "../admin/useWorkspaceSettings";
import { fillTemplate, unknownPlaceholders } from "./followUpText";

type Settings = WorkspaceSettings["follow_ups"];
type Key = "shipped" | "delivered" | "review_request";

const KEY: Record<FollowUpKind, Key> = {
  shipped: "shipped",
  delivered: "delivered",
  "review-request": "review_request",
};

const WHEN: Record<FollowUpKind, string> = {
  shipped: "Offered when Etsy marks the order shipped, with its tracking.",
  delivered: "Offered once Printify reports the parcel delivered.",
  "review-request":
    "Offered when the buyer answers the check-in happily and hasn't left a review. Nobody unhappy is ever asked.",
};

/** The three messages: each on or off, when it goes, and its text beside a preview. Every
 * field saves on its own, through `settings.yaml`'s `follow_ups` section. */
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
      {catalog.templates.map((template) => (
        <MessageCard
          key={template.kind}
          kind={template.kind}
          title={template.title}
          defaultText={template.default_text}
          settings={settings}
          catalog={catalog}
          onSave={(changes) => save({ [KEY[template.kind]]: changes })}
        />
      ))}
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

function MessageCard({
  kind,
  title,
  defaultText,
  settings,
  catalog,
  onSave,
}: {
  kind: FollowUpKind;
  title: string;
  defaultText: string;
  settings: Settings;
  catalog: FollowUpMessages;
  onSave: (changes: Changes) => void;
}) {
  const message = settings[KEY[kind]] ?? { send: true, text: null };
  const saved = message.text?.trim() ? message.text : null;
  const [text, setText] = useState(saved ?? defaultText);
  const [send, setSend] = useState(message.send);
  const area = useRef<HTMLTextAreaElement>(null);
  const known = catalog.placeholders.map((p) => p.name);
  const unknown = unknownPlaceholders(text, known);
  const afterDays = kind === "delivered" ? (settings.delivered?.after_days ?? 1) : null;
  const [days, setDays] = useState(String(afterDays ?? 1));

  function commit(next: string) {
    if (unknownPlaceholders(next, known).length) return;
    const value = next.trim() === defaultText.trim() ? null : next;
    if (value !== saved) onSave({ text: value });
  }

  function insert(name: string) {
    const el = area.current;
    const token = `{${name}}`;
    const at = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? at;
    const next = text.slice(0, at) + token + text.slice(end);
    setText(next);
    commit(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + token.length, at + token.length);
    });
  }

  function reset() {
    setText(defaultText);
    if (saved !== null) onSave({ text: null });
  }

  const daysValue = Number(days);
  const daysValid = /^\d+$/.test(days) && daysValue >= 0 && daysValue <= 7;
  return (
    <section className={`fu-template${send ? "" : " fu-template--off"}`} aria-label={title}>
      <header className="fu-template__head">
        <h3 className="fu-template__title">{title}</h3>
        <label className="fu-switch">
          <input
            type="checkbox"
            checked={send}
            onChange={(event) => {
              setSend(event.target.checked);
              onSave({ send: event.target.checked });
            }}
          />
          <span>{send ? "On" : "Off"}</span>
        </label>
      </header>
      <p className="fu-template__when co-small co-muted">
        {WHEN[kind]}
        {kind === "delivered" && (
          <span className="fu-days">
            {" Wait "}
            <input
              type="text"
              inputMode="numeric"
              className="input fu-days__input"
              aria-label="Days after delivery"
              aria-invalid={!daysValid}
              value={days}
              onChange={(event) => setDays(event.target.value)}
              onBlur={() =>
                daysValid && daysValue !== afterDays && onSave({ after_days: daysValue })
              }
            />
            {` ${daysValue === 1 ? "day" : "days"} first, so they've tried it on (0 to 7).`}
          </span>
        )}
      </p>
      <div className="fu-template__grid">
        <div className="fu-template__edit">
          <textarea
            ref={area}
            className="input fu-template__text"
            aria-label={`${title} text`}
            value={text}
            rows={Math.max(8, text.split("\n").length + 1)}
            onChange={(event) => setText(event.target.value)}
            onBlur={() => commit(text)}
          />
          <div className="fu-chips" aria-label="Insert a placeholder">
            {catalog.placeholders.map((p) => (
              <button
                key={p.name}
                type="button"
                className="fu-chip"
                title={`Insert {${p.name}}`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => insert(p.name)}
              >
                {p.label}
              </button>
            ))}
          </div>
          {unknown.length > 0 && (
            <p className="app__status co-sync-error" role="alert">
              {unknown.map((name) => `{${name}}`).join(", ")} isn't something the app can fill. It
              won't save until it's fixed.
            </p>
          )}
          {text.trim() !== defaultText.trim() && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={reset}>
              Reset to the default
            </button>
          )}
        </div>
        <div className="fu-preview">
          <span className="fu-preview__label co-small co-muted">Preview for a sample order</span>
          <p className="fu-message">
            {fillTemplate(text, { ...catalog.sample, signature: settings.signature ?? null })}
          </p>
          <span className="co-small co-muted">Lines whose placeholder is empty are left out.</span>
        </div>
      </div>
    </section>
  );
}
