import { useEffect, useRef, useState } from "react";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CaretUpIcon } from "@phosphor-icons/react/dist/csr/CaretUp";
import { DotsSixVerticalIcon } from "@phosphor-icons/react/dist/csr/DotsSixVertical";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import {
  getModelCatalogs,
  type ModelCatalogs,
  type ProviderPreference,
} from "../../api/workspaceSettings";
import type { components } from "../../api/schema";
import { useIsPhone } from "../../phone/usePhone";
import { DISCOVERY, Panel, SELECT } from "./Panel";

type ProviderCatalog = components["schemas"]["ProviderCatalog"];
type ModelChoice = components["schemas"]["ModelChoice"];

const names = ["codex", "claude", "grok"] as const;
type ProviderName = (typeof names)[number];
const labels = { codex: "Codex", claude: "Claude", grok: "Grok" };
const sources = {
  codex: "from codex debug models",
  claude: "curated list",
  grok: "from grok models",
};
const complete = (initial: ProviderPreference[]): ProviderPreference[] => [
  ...initial,
  ...names
    .filter((name) => !initial.some((p) => p.name === name))
    .map((name) => ({ name, enabled: false })),
];

export function AiProviders({
  initial,
  onSave,
  locked,
}: {
  initial: ProviderPreference[];
  onSave: (providers: ProviderPreference[]) => void;
  locked: boolean;
}) {
  const [rows, setRows] = useState(() => complete(initial));
  const committed = useRef(JSON.stringify(complete(initial)));
  const [blocked, setBlocked] = useState(false);
  const [catalogs, setCatalogs] = useState<ModelCatalogs | null>(null);
  const [busy, setBusy] = useState(true);
  const [problem, setProblem] = useState(false);
  const alive = useRef(false);
  const refreshing = useRef(false);
  const drag = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    alive.current = true;
    getModelCatalogs().then(
      (loaded) => {
        if (active) {
          setCatalogs(loaded);
          setBusy(false);
        }
      },
      () => {
        if (active) {
          setProblem(true);
          setBusy(false);
        }
      },
    );
    return () => {
      active = false;
      alive.current = false;
    };
  }, []);

  const refresh = async () => {
    if (refreshing.current) return;
    refreshing.current = true;
    setBusy(true);
    try {
      const loaded = await getModelCatalogs(true);
      if (alive.current) {
        setCatalogs(loaded);
        setProblem(false);
      }
    } catch {
      if (alive.current) setProblem(true);
    } finally {
      refreshing.current = false;
      if (alive.current) setBusy(false);
    }
  };
  const commit = (next = rows) => {
    if (locked || JSON.stringify(next) === committed.current) return;
    committed.current = JSON.stringify(next);
    onSave(
      next.map(({ name, enabled, model, effort }) => ({
        name,
        enabled: enabled ?? true,
        ...(model ? { model } : {}),
        ...(effort ? { effort } : {}),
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
  const count = rows.filter((p) => p.enabled !== false).length;
  const failed = problem || Object.values(catalogs?.providers ?? {}).some((p) => p?.problem);
  const allFailed = problem || (!!catalogs && names.every((n) => catalogs.providers?.[n]?.problem));
  let number = 0;
  return (
    <Panel id="settings-providers" title="AI providers" lede={<ProvidersLede />}>
      <div className={DISCOVERY}>
        <span role="status">{discoveryStatus(busy, failed)}</span>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy}
          onClick={() => void refresh()}
        >
          {busy ? "Refreshing…" : "Refresh lists"}
        </button>
      </div>
      {allFailed && (
        <p className="adm-warn" role="alert">
          <WarningIcon size={16} />
          <span>
            Could not read the model lists. You can keep a saved choice or use Account default.
            Refresh to try again.
          </span>
        </p>
      )}
      {blocked && (
        <p className="adm-warn" role="status">
          At least one provider stays on
        </p>
      )}
      <ol className="b-chain relative m-0 list-none p-0 before:absolute before:top-[22px] before:bottom-[22px] before:left-[15px] before:w-[2px] before:bg-ink-14">
        {rows.map((p, index) => {
          const enabled = p.enabled !== false;
          return (
            <ProviderRow
              key={p.name}
              preference={p}
              step={enabled ? ++number : null}
              catalog={catalogs?.providers?.[p.name]}
              problem={problem}
              allFailed={allFailed}
              locked={locked}
              onToggle={() => {
                if (enabled && count === 1) {
                  setBlocked(true);
                  return;
                }
                setBlocked(false);
                update(p.name, { enabled: !enabled }, true);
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
          );
        })}
      </ol>
    </Panel>
  );
}

const REORDER_BUTTON =
  "adm-reorder__btn inline-grid h-[44px] w-[44px] place-items-center rounded-sm border border-divider p-0 text-ink-70 [background:var(--color-bg)] disabled:opacity-35";
// A provider's number is a button; on a phone, a 44px hit area around the circle.
const STEP_NUMBER =
  "relative z-1 grid h-[32px] w-[32px] cursor-pointer place-items-center rounded-[50%] font-[inherit] text-[length:inherit] leading-[inherit] font-bold hover:[box-shadow:0_0_0_2px_var(--color-accent)] focus-visible:[outline:2px_solid_var(--color-accent)] focus-visible:outline-offset-3 phone:h-[36px] phone:w-[36px] phone:after:absolute phone:after:inset-[-4px] phone:after:rounded-[50%]";

function discoveryStatus(busy: boolean, failed: boolean): string {
  if (busy) return "Checking installed CLIs…";
  if (failed) return "Model lists unavailable. Saved choices are kept.";
  return "Model lists loaded. Cached for 30 minutes.";
}

type Choices = {
  models: ModelChoice[];
  selectedModel: ModelChoice | undefined;
  efforts: string[];
  staleModel: boolean;
  staleEffort: boolean;
};

function choicesFor(
  p: ProviderPreference,
  catalog: ProviderCatalog | undefined,
  problem: boolean,
): Choices {
  const available = !!catalog && !catalog.problem && !problem;
  const models = available ? (catalog.models ?? []) : [];
  const selectedModel = models.find((m) => m.id === p.model);
  let efforts: string[] = [];
  if (p.name === "codex" && p.model) efforts = selectedModel?.efforts ?? [];
  else if (available) efforts = catalog.efforts ?? [];
  return {
    models,
    selectedModel,
    efforts,
    staleModel: available && !!p.model && !selectedModel,
    staleEffort: available && !!p.effort && !efforts.includes(p.effort),
  };
}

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
  if (isPhone) {
    return (
      <>
        Each run starts at the top and falls through if a provider is unavailable or rejects its
        saved model or reasoning. Tap a number to turn it off, or a dash to turn it on. Use the
        arrows to reorder. Changes start with the next run.
      </>
    );
  }
  return (
    <>
      Each run starts at the top and falls through if a provider is unavailable or rejects its saved
      model or reasoning. Click a number to turn it off, or a dash to turn it on. Drag a handle or
      use its Up/Down keys to reorder. Changes start with the next run.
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
      className="inline-flex cursor-grab rounded-sm p-[2px] text-ink-45 [border:none] [background:none] focus-visible:[outline:2px_solid_var(--color-accent)]"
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
  catalog,
  problem,
  allFailed,
  locked,
  onToggle,
  onChange,
  onCommit,
  drag,
}: {
  preference: ProviderPreference;
  step: number | null;
  catalog: ProviderCatalog | undefined;
  problem: boolean;
  allFailed: boolean;
  locked: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<ProviderPreference>) => void;
  onCommit: () => void;
  drag: RowDrag;
}) {
  const enabled = step !== null;
  const name = p.name as ProviderName;
  const label = labels[name];
  const { models, selectedModel, efforts, staleModel, staleEffort } = choicesFor(
    p,
    catalog,
    problem,
  );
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
        className={`sp-num ${STEP_NUMBER} ${enabled ? "text-bg [background:var(--color-accent)] [border:none]" : "text-ink-50 [background:var(--color-bg)] [border:2px_dashed_color-mix(in_srgb,var(--color-text)_30%,transparent)]"}`}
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
          <span className="b-step__name text-[15px] font-bold">{label}</span>
          <span className="flex-1" />
          {!enabled && <span className="text-[13px] text-ink-60">Off — runs skip it</span>}
        </div>
        {catalog?.problem && !allFailed && (
          <p className="adm-warn">
            <WarningIcon size={16} />
            <span>{catalog.problem} Keep a saved choice or use Account default.</span>
          </p>
        )}
        {enabled && (
          <div className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-3 [@media(max-width:580px)]:grid-cols-[1fr]">
            <ChoiceSelect
              id={`model-${p.name}`}
              label={`Model · ${sources[name]}`}
              ariaLabel={`${label} model`}
              saved={p.model}
              offered={!!selectedModel}
              stale={staleModel}
              options={models.map((model) => ({ value: model.id, label: model.label }))}
              onChange={(value) => onChange({ model: value })}
              onCommit={onCommit}
            />
            <ChoiceSelect
              id={`effort-${p.name}`}
              label="Reasoning"
              ariaLabel={`${label} reasoning`}
              saved={p.effort}
              offered={!!p.effort && efforts.includes(p.effort)}
              stale={staleEffort}
              options={efforts.map((effort) => ({ value: effort, label: effort }))}
              onChange={(value) => onChange({ effort: value })}
              onCommit={onCommit}
            />
          </div>
        )}
        {staleModel && (
          <p className="adm-warn" role="status">
            <WarningIcon size={15} />
            <span>
              {p.model} is no longer offered by the {label} CLI. Runs still pass it; if {label}{" "}
              refuses it, the chain moves on.
            </span>
          </p>
        )}
        {staleEffort && (
          <p className="adm-warn" role="status">
            <WarningIcon size={15} />
            <span>
              {p.effort} is no longer offered for this model. Runs still pass it; if {label} refuses
              it, the chain moves on.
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
  saved,
  offered,
  stale,
  options,
  onChange,
  onCommit,
}: {
  id: string;
  label: string;
  ariaLabel: string;
  saved: string | null | undefined;
  offered: boolean;
  stale: boolean;
  options: { value: string; label: string }[];
  onChange: (value: string | null) => void;
  onCommit: () => void;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-[5px] block text-[12px] text-ink-70">
        {label}
      </label>
      <select
        id={id}
        aria-label={ariaLabel}
        className={`${SELECT} ${stale ? "border-warning" : ""}`}
        value={saved ?? ""}
        onChange={(event) => onChange(event.target.value || null)}
        onBlur={onCommit}
      >
        <option value="">Account default</option>
        {saved && !offered && (
          <option value={saved}>{stale ? `${saved} (not offered)` : saved}</option>
        )}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}
