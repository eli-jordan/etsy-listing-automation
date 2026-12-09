import { useRef, useState } from "react";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CaretUpIcon } from "@phosphor-icons/react/dist/csr/CaretUp";
import { DotsSixVerticalIcon } from "@phosphor-icons/react/dist/csr/DotsSixVertical";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import type { ProviderPreference } from "../../api/workspaceSettings";
import { useIsPhone } from "../../phone/usePhone";
import { Panel, SELECT } from "./Panel";

type Catalog = {
  label: string;
  effortOption: string | null;
  models: string[];
  efforts: string[];
};

const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

/** The T3 Code providers AI Mode offers, by provider instance id, with the models and the
 * model option a reasoning choice is passed as, when T3 Code publishes one. A saved model
 * outside the list still runs. */
const CATALOG: Record<string, Catalog> = {
  codex: {
    label: "Codex",
    effortOption: "reasoningEffort",
    models: ["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-terra", "gpt-6.1-sol", "gpt-6-astra"],
    efforts: EFFORTS,
  },
  claudeAgent: {
    label: "Claude",
    effortOption: "effort",
    models: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-fable-5-2", "claude-haiku-5-5"],
    efforts: EFFORTS,
  },
  cursor: {
    label: "Grok",
    effortOption: null,
    models: ["grok-4.7", "grok-4.6", "grok-build"],
    efforts: [],
  },
};

const catalogOf = (name: string): Catalog =>
  CATALOG[name] ?? { label: name, effortOption: null, models: [], efforts: [] };

export function AiProviders({
  initial,
  onSave,
  locked,
}: {
  initial: ProviderPreference[];
  onSave: (providers: ProviderPreference[]) => void;
  locked: boolean;
}) {
  const [rows, setRows] = useState(initial);
  const committed = useRef(JSON.stringify(initial));
  const [blocked, setBlocked] = useState(false);
  const drag = useRef<string | null>(null);

  const commit = (next = rows) => {
    if (locked || JSON.stringify(next) === committed.current) return;
    committed.current = JSON.stringify(next);
    onSave(
      next.map(({ name, enabled, model, options }) => ({
        name,
        enabled,
        model,
        ...(options && Object.keys(options).length > 0 ? { options } : {}),
      })),
    );
  };
  const update = (name: string, patch: Partial<ProviderPreference>, save: boolean) => {
    const next = rows.map((row) => (row.name === name ? { ...row, ...patch } : row));
    setRows(next);
    if (save) commit(next);
  };
  const move = (from: number, to: number) => {
    const row = rows[from];
    if (locked || !row || from === to || to < 0 || to >= rows.length) return;
    const next = [...rows];
    next.splice(from, 1);
    next.splice(to, 0, row);
    setRows(next);
    commit(next);
  };
  const count = rows.filter((p) => p.enabled).length;
  let number = 0;
  return (
    <Panel id="settings-providers" title="AI providers" lede={<ProvidersLede />}>
      {blocked && (
        <p className="adm-warn" role="status">
          At least one provider stays on
        </p>
      )}
      <ol className="b-chain relative m-0 list-none p-0 before:absolute before:top-[22px] before:bottom-[22px] before:left-[15px] before:w-[2px] before:bg-ink-14">
        {rows.map((p, index) => (
          <ProviderRow
            key={p.name}
            preference={p}
            step={p.enabled ? ++number : null}
            locked={locked}
            onToggle={() => {
              if (p.enabled && count === 1) {
                setBlocked(true);
                return;
              }
              setBlocked(false);
              update(p.name, { enabled: !p.enabled }, true);
            }}
            onChange={(patch) => update(p.name, patch, false)}
            onCommit={() => commit()}
            drag={{
              start: () => {
                drag.current = p.name;
              },
              end: () => {
                drag.current = null;
              },
              drop: () => {
                if (drag.current)
                  move(
                    rows.findIndex((row) => row.name === drag.current),
                    index,
                  );
                drag.current = null;
              },
              active: () => drag.current !== null,
              move: (by) => move(index, index + by),
              first: index === 0,
              last: index === rows.length - 1,
            }}
          />
        ))}
      </ol>
    </Panel>
  );
}

const REORDER_BUTTON =
  "adm-reorder__btn inline-grid h-[44px] w-[44px] place-items-center rounded-sm border border-divider p-0 text-ink-muted [background:var(--color-bg)] disabled:opacity-35";
// A provider's number is a button; on a phone, a 44px hit area around the circle.
const STEP_NUMBER =
  "relative z-1 grid h-[32px] w-[32px] cursor-pointer place-items-center rounded-[50%] font-[inherit] text-[length:inherit] leading-[inherit] font-bold hover:[box-shadow:0_0_0_2px_var(--color-accent)] focus-visible:[outline:2px_solid_var(--color-accent)] focus-visible:outline-offset-3 phone:h-[36px] phone:w-[36px] phone:after:absolute phone:after:inset-[-4px] phone:after:rounded-[50%]";

type RowDrag = {
  start: () => void;
  end: () => void;
  drop: () => void;
  active: () => boolean;
  move: (by: number) => void;
  first: boolean;
  last: boolean;
};

function ProvidersLede() {
  const isPhone = useIsPhone();
  const how = isPhone
    ? "Tap a number to turn it off, or a dash to turn it on. Use the arrows to reorder."
    : "Click a number to turn it off, or a dash to turn it on. Drag a handle or use its Up/Down keys to reorder.";
  return (
    <>
      Each task runs as a thread in T3 Code, so T3 Code must be running. A run starts at the top and
      falls through when a provider&apos;s turn fails, including a provider turned off in T3 Code,
      whose run shows T3 Code&apos;s reason. {how} Changes start with the next run.
    </>
  );
}

function ReorderControl({
  label,
  locked,
  drag,
}: {
  label: string;
  locked: boolean;
  drag: RowDrag;
}) {
  const isPhone = useIsPhone();
  // Native drag and drop does not answer a finger.
  if (isPhone) {
    return (
      <span className="inline-flex gap-[2px]">
        <button
          type="button"
          className={REORDER_BUTTON}
          aria-label={`Move ${label} up`}
          disabled={locked || drag.first}
          onClick={() => drag.move(-1)}
        >
          <CaretUpIcon size={18} weight="bold" />
        </button>
        <button
          type="button"
          className={REORDER_BUTTON}
          aria-label={`Move ${label} down`}
          disabled={locked || drag.last}
          onClick={() => drag.move(1)}
        >
          <CaretDownIcon size={18} weight="bold" />
        </button>
      </span>
    );
  }
  return (
    <button
      type="button"
      className="inline-flex cursor-grab rounded-sm p-[2px] text-ink-faint [border:none] [background:none] focus-visible:[outline:2px_solid_var(--color-accent)]"
      draggable={!locked}
      aria-label={`Move ${label}. Use the up and down arrow keys.`}
      onDragStart={(event) => {
        drag.start();
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", label);
      }}
      onDragEnd={drag.end}
      onKeyDown={(event) => {
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          drag.move(event.key === "ArrowUp" ? -1 : 1);
        }
      }}
    >
      <DotsSixVerticalIcon size={18} />
    </button>
  );
}

function ProviderRow({
  preference: p,
  step,
  locked,
  onToggle,
  onChange,
  onCommit,
  drag,
}: {
  preference: ProviderPreference;
  step: number | null;
  locked: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<ProviderPreference>) => void;
  onCommit: () => void;
  drag: RowDrag;
}) {
  const enabled = step !== null;
  const { label, effortOption, models, efforts } = catalogOf(p.name);
  const effort = effortOption === null ? null : (p.options?.[effortOption] ?? null);
  const unlisted = !models.includes(p.model);
  const withEffort = (option: string, value: string | null) => {
    const options = Object.fromEntries(
      Object.entries(p.options ?? {}).filter(([key]) => key !== option),
    );
    return value === null ? options : { ...options, [option]: value };
  };
  return (
    <li
      className="relative grid grid-cols-[32px_minmax(0,1fr)] gap-3 py-2 phone:grid-cols-[36px_minmax(0,1fr)] phone:gap-2"
      onDragOver={(event) => {
        if (drag.active()) event.preventDefault();
      }}
      onDrop={(event) => {
        event.preventDefault();
        drag.drop();
      }}
    >
      <button
        type="button"
        className={`sp-num ${STEP_NUMBER} ${enabled ? "text-bg [background:var(--color-accent)] [border:none]" : "text-ink-faint [background:var(--color-bg)] [border:2px_dashed_color-mix(in_srgb,var(--color-text)_30%,transparent)]"}`}
        aria-pressed={enabled}
        aria-label={
          enabled ? `${label} is step ${step}. Turn it off` : `${label} is off. Turn it on`
        }
        onClick={onToggle}
      >
        {step ?? "–"}
      </button>
      <div
        className={`min-w-0 rounded-md border border-divider p-3 ${enabled ? "bg-bg" : "border-dashed [background:transparent]"}`}
      >
        <div className="mb-3 flex items-center gap-3">
          <ReorderControl label={label} locked={locked} drag={drag} />
          <span className="b-step__name text-base font-bold">{label}</span>
          <span className="flex-1" />
          {!enabled && <span className="text-md text-ink-soft">Off — runs skip it</span>}
        </div>
        {enabled && (
          <div className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-3 [@media(max-width:580px)]:grid-cols-[1fr]">
            <ChoiceSelect
              id={`model-${p.name}`}
              label="Model"
              ariaLabel={`${label} model`}
              value={p.model}
              options={unlisted ? [p.model, ...models] : models}
              onChange={(value) => onChange({ model: value ?? p.model })}
              onCommit={onCommit}
            />
            {effortOption !== null && (
              <ChoiceSelect
                id={`effort-${p.name}`}
                label="Reasoning"
                ariaLabel={`${label} reasoning`}
                value={effort}
                empty="Model default"
                options={
                  effort === null || efforts.includes(effort) ? efforts : [effort, ...efforts]
                }
                onChange={(value) => onChange({ options: withEffort(effortOption, value) })}
                onCommit={onCommit}
              />
            )}
          </div>
        )}
        {enabled && unlisted && (
          <p className="adm-warn" role="status">
            <WarningIcon size={15} />
            <span>
              {p.model} isn&apos;t in this list. Runs still pass it; if T3 Code refuses it, the
              chain moves on.
            </span>
          </p>
        )}
      </div>
    </li>
  );
}

function ChoiceSelect({
  id,
  label,
  ariaLabel,
  value,
  empty,
  options,
  onChange,
  onCommit,
}: {
  id: string;
  label: string;
  ariaLabel: string;
  value: string | null;
  empty?: string;
  options: string[];
  onChange: (value: string | null) => void;
  onCommit: () => void;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-[5px] block text-sm text-ink-muted">
        {label}
      </label>
      <select
        id={id}
        aria-label={ariaLabel}
        className={SELECT}
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value || null)}
        onBlur={onCommit}
      >
        {empty !== undefined && <option value="">{empty}</option>}
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </div>
  );
}
