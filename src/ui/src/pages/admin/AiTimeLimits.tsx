import { useRef, useState } from "react";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import type { ProviderPreference, SettingsChanges } from "../../api/workspaceSettings";
import { AiProviders } from "./AiProviders";
import { Panel } from "./Panel";
import { Range, SLIDER_STRONG, SLIDER_TICKS, SLIDER_VALUE } from "./Range";

const STEP_MIN = 1;
const STEP_MAX = 15;
const RUN_MIN = 5;
const RUN_MAX = 60;

/** ADR-0057: the whole run must cover every enabled provider's step. */
const runFloor = (enabled: number, step: number) => Math.max(RUN_MIN, enabled * step);

const LIMIT_VALUE = `${SLIDER_VALUE} flex items-baseline justify-between gap-2 font-semibold`;
const LIMIT_HINT = "mt-2 mb-3 text-[13px] leading-[1.55] text-ink-65";
const LIMIT_TICKS = `${SLIDER_TICKS} *:text-center *:whitespace-nowrap`;

type Limits = { step: number; run: number };
const enabledCount = (providers: ProviderPreference[]) =>
  providers.filter((p) => p.enabled ?? true).length;

export function AiSettingsSections({
  providers,
  limits,
  locked,
  fieldErrors,
  onSave,
}: {
  providers: ProviderPreference[];
  limits: Limits;
  locked: boolean;
  fieldErrors: Record<string, string>;
  onSave: (changes: SettingsChanges) => void;
}) {
  const [enabled, setEnabled] = useState(() => enabledCount(providers));
  const [live, setLive] = useState(limits);
  const committed = useRef(limits);
  const [notice, setNotice] = useState("");

  const saveProviders = (next: ProviderPreference[]) => {
    const count = enabledCount(next);
    setEnabled(count);
    const floor = runFloor(count, committed.current.step);
    if (floor <= committed.current.run) {
      onSave({ providers: next });
      return;
    }
    setNotice(
      `Run limit increased from ${committed.current.run} to ${floor} minutes because another provider is on.`,
    );
    committed.current = { ...committed.current, run: floor };
    setLive((current) => ({ ...current, run: Math.max(current.run, floor) }));
    onSave({ providers: next, run_limit_minutes: floor });
  };

  const change = (step: number, run: number) => {
    const floor = runFloor(enabled, step);
    const saved = committed.current.run;
    if (step !== live.step)
      setNotice(floor > saved ? raisedNotice(saved, floor, enabled, step) : "");
    setLive({ step, run: Math.max(run, floor) });
  };

  const commit = () => {
    const changes: SettingsChanges = {};
    if (live.step !== committed.current.step) changes.step_limit_minutes = live.step;
    if (live.run !== committed.current.run) changes.run_limit_minutes = live.run;
    if (!Object.keys(changes).length || locked) return;
    committed.current = live;
    onSave(changes);
  };

  return (
    <>
      <AiProviders initial={providers} locked={locked} onSave={saveProviders} />
      <Errors errors={fieldErrors} prefix="ai.providers" />
      <TimeLimits
        step={live.step}
        run={live.run}
        enabled={enabled}
        notice={notice}
        onChange={change}
        onCommit={commit}
        errors={fieldErrors}
      />
    </>
  );
}

function Errors({ errors, prefix }: { errors: Record<string, string>; prefix: string }) {
  return (
    <>
      {Object.entries(errors)
        .filter(([key]) => key.startsWith(prefix) || (prefix === "ai.providers" && key === "ai"))
        .map(([key, message]) => (
          <p role="alert" key={key}>
            {key}: {message}
          </p>
        ))}
    </>
  );
}

function TimeLimits({
  step,
  run,
  enabled,
  notice,
  onChange,
  onCommit,
  errors,
}: {
  step: number;
  run: number;
  enabled: number;
  notice: string;
  onChange: (step: number, run: number) => void;
  onCommit: () => void;
  errors: Record<string, string>;
}) {
  const floor = runFloor(enabled, step);
  return (
    <Panel
      id="settings-limits"
      title="AI time limits"
      lede="Applies to every AI run, including briefs, market queries and batch drafts. Changes start with the next run."
    >
      <div className="grid grid-cols-2 gap-6 [@media(max-width:767px)]:grid-cols-[1fr]">
        <div>
          <label className={LIMIT_VALUE} htmlFor="settings-step-limit">
            Per step <strong className={SLIDER_STRONG}>{step} min</strong>
          </label>
          <p className={LIMIT_HINT}>
            One provider attempt and its repair share this time. A fallback provider gets a fresh
            allowance.
          </p>
          <Range
            id="settings-step-limit"
            min={STEP_MIN}
            max={STEP_MAX}
            step={1}
            value={step}
            aria-valuetext={`${step} minutes per step`}
            fill={((step - STEP_MIN) / (STEP_MAX - STEP_MIN)) * 100}
            onChange={(event) => onChange(Number(event.target.value), run)}
            onPointerUp={onCommit}
            onKeyUp={onCommit}
            onBlur={onCommit}
          />
          <div className={LIMIT_TICKS} aria-hidden="true">
            <span>{STEP_MIN} min</span>
            <span>{STEP_MAX} min</span>
          </div>
        </div>
        <div>
          <label className={LIMIT_VALUE} htmlFor="settings-run-limit">
            Whole run <strong className={SLIDER_STRONG}>{run} min</strong>
          </label>
          <p className={LIMIT_HINT}>
            The upper bound for all attempts and research together. Running jobs keep their current
            limit.
          </p>
          <Range
            id="settings-run-limit"
            min={floor}
            max={RUN_MAX}
            step={1}
            value={run}
            aria-valuetext={`${run} minutes for the whole run; minimum ${floor}`}
            fill={floor === RUN_MAX ? 100 : ((run - floor) / (RUN_MAX - floor)) * 100}
            onChange={(event) => onChange(step, Number(event.target.value))}
            onPointerUp={onCommit}
            onKeyUp={onCommit}
            onBlur={onCommit}
          />
          <div className={LIMIT_TICKS} aria-hidden="true">
            <span>{floor} min</span>
            <span>{RUN_MAX} min</span>
          </div>
        </div>
      </div>
      <p className="text-[13px]">
        Minimum whole run: <strong>{floor} minutes</strong> with {enabled} enabled{" "}
        {enabled === 1 ? "provider" : "providers"} × {step} minutes per step
        {enabled * step < RUN_MIN ? ` (${RUN_MIN}-minute minimum)` : ""}.
      </p>
      <div role="status" className={notice ? "adm-warn mb-4" : undefined}>
        {notice && (
          <>
            <WarningIcon size={18} />
            <span>{notice} Both values save together.</span>
          </>
        )}
      </div>
      <p className={LIMIT_HINT}>
        Turning a provider off or lowering the step limit leaves your whole-run limit where you set
        it.
      </p>
      <Errors errors={errors} prefix="ai.step_limit_minutes" />
      <Errors errors={errors} prefix="ai.run_limit_minutes" />
    </Panel>
  );
}

function raisedNotice(saved: number, floor: number, enabled: number, step: number): string {
  const providers = enabled === 1 ? "provider" : "providers";
  return `Run limit increased from ${saved} to ${floor} minutes to allow ${enabled} ${providers} × ${step} minutes.`;
}
