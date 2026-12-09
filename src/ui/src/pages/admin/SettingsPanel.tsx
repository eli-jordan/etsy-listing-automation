import { useRef, useState } from "react";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { mergeChanges, type Changes } from "./settingsChanges";
import { useWorkspaceSettings } from "./useWorkspaceSettings";
import type { SaveStatus } from "./useSaveQueue";
import { MarketWeights } from "./MarketWeights";
import { AiSettingsSections } from "./AiTimeLimits";
import { TemplatePositions } from "./TemplatePositions";
import { CustomDesignsSettings } from "./CustomDesigns";
import { NotificationsSection } from "./NotificationsSection";
import { type BackupPage, BackupSection } from "./backup/BackupSection";
import type { BackupConnected } from "../../api/backup";
import type { SettingsChanges } from "../../api/workspaceSettings";
import "./settings.css";
import { PANEL, PANEL_LEDE, PANEL_TITLE, Panel } from "./Panel";
import { Range, SLIDER, SLIDER_STRONG, SLIDER_TICKS, SLIDER_VALUE } from "./Range";

// Not the global fieldset card (index.css): its background would paint the gaps between panels.
const FIELDS = "m-0 min-w-0 p-0 [border:0] [background:none] disabled:opacity-55";
const NOTICE_TEXT = "min-w-[min(20rem,100%)] flex-1 [overflow-wrap:anywhere] whitespace-pre-line";

export type SettingsSection = "notifications" | "ai" | "rendering" | "custom" | "backup";

type MergedKey = "custom_designs" | "notifications";

export function SettingsPanel({
  section = "ai",
  backupPage = "status",
  onBackupPage = () => undefined,
}: {
  section?: SettingsSection;
  backupPage?: BackupPage;
  onBackupPage?: (page: BackupPage) => void;
}) {
  const state = useWorkspaceSettings();
  const { settings, status } = state;
  // Every Custom designs (or Notifications) field saves under its section's one key, and the
  // save queue keeps only the newest save per key: each save carries every field of that
  // section changed since the panel loaded, so a failed earlier one rides along and Retry
  // replays it too.
  const held = useRef<Partial<Record<MergedKey, { version: number; changes: Changes }>>>({});
  const saveMerged = (key: MergedKey, changes: Changes) => {
    const prior = held.current[key];
    const since = prior?.version === state.loadedVersion ? prior.changes : {};
    const merged = mergeChanges(since, changes);
    held.current[key] = { version: state.loadedVersion, changes: merged };
    state.save({ [key]: merged } as SettingsChanges);
  };
  // Outlives BackupSection, which the reload after set-up remounts.
  const [connected, setConnected] = useState<BackupConnected | null>(null);
  if (state.loadError)
    return (
      <section className={PANEL} aria-labelledby="settings-invalid">
        <h2 className={PANEL_TITLE} id="settings-invalid">
          Settings could not be loaded
        </h2>
        <div className="adm-warn my-4 flex-wrap" role="alert">
          <WarningIcon size={20} />
          <span className={NOTICE_TEXT}>{state.loadError}</span>
        </div>
        <p className={PANEL_LEDE}>
          Correct that key in settings.yaml, then check again. Your file has not been changed.
        </p>
        <button className="btn btn-primary mt-4" onClick={() => void state.reload()}>
          Check file again
        </button>
      </section>
    );
  if (!settings) return <p role="status">Loading settings…</p>;
  return (
    <div className="relative max-w-[860px]">
      {state.locked && (
        <div className="adm-warn flex-wrap" role="alert">
          <span className={NOTICE_TEXT}>
            Settings changed on disk. Nothing was overwritten. Reload, then make your change again.
          </span>
          <button
            className="btn btn-secondary flex-none whitespace-nowrap"
            onClick={() => void state.reload()}
          >
            Reload settings
          </button>
        </div>
      )}
      <div
        role="status"
        hidden={section === "backup"}
        className={
          status.kind === "error" ? "adm-warn flex-wrap" : "adm-save absolute top-4 right-6"
        }
      >
        {status.kind === "error" && <WarningIcon size={20} />}
        <span className={status.kind === "error" ? NOTICE_TEXT : undefined}>
          {statusText(status)}
        </span>
      </div>
      {status.kind === "error" && section !== "backup" && (
        <button className="btn btn-secondary" onClick={state.retry}>
          Retry save
        </button>
      )}
      <fieldset disabled={state.locked} className={FIELDS} hidden={section !== "ai"}>
        <AiSettingsSections
          key={`ai-${state.loadedVersion}`}
          providers={settings.providers}
          limits={{ step: settings.step_limit_minutes, run: settings.run_limit_minutes }}
          locked={state.locked}
          fieldErrors={state.fieldErrors}
          onSave={state.save}
        />
        <Batch
          key={state.loadedVersion}
          initial={settings.concurrency}
          onSave={(concurrency) => state.save({ concurrency })}
        />
        {state.fieldErrors["batch_ai.concurrency"] && (
          <p role="alert">{state.fieldErrors["batch_ai.concurrency"]}</p>
        )}
        <MarketWeights
          key={`market-${state.loadedVersion}`}
          weights={settings.weights}
          defaults={settings.default_weights}
          locked={state.locked}
          onSave={(weights) => state.save({ weights })}
        />
        {Object.entries(state.fieldErrors)
          .filter(([key]) => key.startsWith("market_seo"))
          .map(([key, message]) => (
            <p role="alert" key={key}>
              {key}: {message}
            </p>
          ))}
      </fieldset>
      <fieldset disabled={state.locked} className={FIELDS} hidden={section !== "rendering"}>
        <TemplatePositions
          key={`positions-${state.loadedVersion}`}
          limits={settings.template_positions}
          shown={section === "rendering"}
          onConfirm={state.confirmSave}
        />
      </fieldset>
      {section === "notifications" && (
        <NotificationsSection
          key={`notifications-${state.loadedVersion}`}
          settings={settings.notifications}
          locked={state.locked}
          onSave={(changes) => saveMerged("notifications", changes)}
        />
      )}
      {section === "custom" && (
        <fieldset disabled={state.locked} className={FIELDS}>
          <CustomDesignsSettings
            key={`custom-${state.loadedVersion}`}
            settings={settings.custom_designs}
            processing={settings.custom_processing}
            fieldErrors={state.fieldErrors}
            onSave={(changes) => saveMerged("custom_designs", changes)}
          />
        </fieldset>
      )}
      {section === "backup" && (
        <fieldset disabled={state.locked} className={FIELDS}>
          <BackupSection
            key={state.loadedVersion}
            page={backupPage}
            onPage={onBackupPage}
            saved={settings.backup ?? null}
            setUp={async (answers) => {
              const outcome = await state.setUp(answers);
              if (outcome.kind === "started") setConnected(outcome.connected ?? null);
              return outcome;
            }}
            connected={connected}
            onConnectedSeen={() => setConnected(null)}
            replaceRepository={state.replaceRepository}
            save={state.confirmSave}
          />
        </fieldset>
      )}
    </div>
  );
}

function Batch({ initial, onSave }: { initial: number; onSave: (value: number) => void }) {
  const [value, setValue] = useState(initial);
  const completed = useRef(initial);
  const commit = () => {
    if (value === completed.current) return;
    completed.current = value;
    onSave(value);
  };
  return (
    <Panel
      id="settings-batch"
      title="Batch AI"
      lede="How many batch listings draft at once. The next dispatch uses this limit; already running drafts finish. Editor runs don't count against it."
    >
      <div className={SLIDER}>
        <span className={SLIDER_VALUE} aria-hidden="true">
          <strong className={SLIDER_STRONG}>{value}</strong> {value === 1 ? "listing" : "listings"}{" "}
          at once
        </span>
        <Range
          min={1}
          max={8}
          step={1}
          value={value}
          aria-label="Listings drafted at once"
          aria-valuetext={`${value} at once`}
          fill={((value - 1) / 7) * 100}
          onChange={(event) => setValue(Number(event.target.value))}
          onPointerUp={commit}
          onKeyUp={commit}
          onBlur={commit}
        />
        <div className={SLIDER_TICKS} aria-hidden="true">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <span
              key={n}
              className={`w-[16px] text-center ${n === value ? "font-bold text-accent-700" : ""}`}
            >
              {n}
            </span>
          ))}
        </div>
      </div>
    </Panel>
  );
}

function statusText(status: SaveStatus): string {
  if (status.kind === "saving") return "Saving…";
  if (status.kind === "saved") return "Saved";
  if (status.kind === "error") return status.message;
  return "";
}
