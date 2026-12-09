import { useEffect, useState } from "react";
import type { StageRuntimeStatus } from "./deployState";
import type { PlanDTO, StagePlanDTO } from "../../types";
import { STAGE_LABELS, stageActions, stageBlocked, stageReason, stageWillRun } from "../../types";
import { StateIcon, type StepState } from "../../components/ui/StateIcon";

type CellState =
  "run" | "skip" | "blocked" | "running" | "applying-log" | "done" | "failed" | "not-reached";

function cellState(
  stagePlan: StagePlanDTO,
  runtime: StageRuntimeStatus | undefined,
  failedEarlier: boolean,
): CellState {
  if (runtime?.kind === "applying") return "running";
  if (runtime?.kind === "applied") return "done";
  if (runtime?.kind === "failed") return "failed";
  if (stageWillRun(stagePlan) && failedEarlier) return "not-reached";
  if (stageBlocked(stagePlan) !== null) return "blocked";
  return stageWillRun(stagePlan) ? "run" : "skip";
}

const ICON: Record<CellState, StepState> = {
  run: "todo",
  skip: "idle",
  blocked: "failed",
  running: "running",
  "applying-log": "idle",
  done: "done",
  failed: "failed",
  "not-reached": "idle",
};

function whyText(
  state: CellState,
  stagePlan: StagePlanDTO,
  runtime: StageRuntimeStatus | undefined,
): string {
  switch (state) {
    case "blocked":
      return "Blocked";
    case "skip":
      return "No changes";
    case "done":
      return "Done";
    case "running":
      return "Running";
    case "failed":
      return (runtime && runtime.kind === "failed" && runtime.message) || "Failed";
    case "not-reached":
      return "Not reached";
    default:
      return stageReason(stagePlan) ?? "";
  }
}

function formatElapsed(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes > 0 ? `${minutes}:${seconds.toString().padStart(2, "0")}` : `${seconds}s`;
}

function StageTimer({ runtime }: { runtime: StageRuntimeStatus }) {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (runtime.kind !== "applying") return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [runtime.kind, runtime.startedAt]);

  const end = runtime.kind === "applying" ? now : runtime.finishedAt;
  return (
    <span
      className="dv-step__timer"
      aria-label={`Elapsed ${formatElapsed(end - runtime.startedAt)}`}
    >
      {formatElapsed(end - runtime.startedAt)}
    </span>
  );
}

function StepCell({
  stagePlan,
  runtime,
  failedEarlier,
}: {
  stagePlan: StagePlanDTO;
  runtime: StageRuntimeStatus | undefined;
  failedEarlier: boolean;
}) {
  const [open, setOpen] = useState(false);
  const state = cellState(stagePlan, runtime, failedEarlier);
  const label = STAGE_LABELS[stagePlan.stage] ?? stagePlan.stage;
  const log = runtime?.kind === "applying" ? runtime.log : null;
  const actions = stageActions(stagePlan);

  return (
    <div className={`dv-step dv-step--${state}`}>
      <div className="dv-step__top">
        <StateIcon state={ICON[state]} />
        <span className="dv-step__name">{label}</span>
        {runtime && <StageTimer runtime={runtime} />}
      </div>
      <div className="dv-step__why">{whyText(state, stagePlan, runtime)}</div>
      {log !== null && <div className="dv-step__log">&rsaquo; {log}</div>}
      {(state === "run" || state === "done") && actions.length > 0 && (
        <details open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
          <summary>
            {actions.length} action{actions.length > 1 ? "s" : ""}
          </summary>
          <ul>
            {actions.map((action, index) => (
              <li key={index}>
                {action.description}
                {action.outputs.length > 0 && (
                  <>
                    {" → "}
                    <span className="font-mono text-sm">{action.outputs[0]?.split("/").pop()}</span>
                  </>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function nest(stagePlans: readonly StagePlanDTO[]): StagePlanDTO[][] {
  const present = new Set(stagePlans.map((s) => s.stage as string));
  const rows: StagePlanDTO[][] = [];
  for (const stagePlan of stagePlans) {
    const parent = stagePlan.group ?? null;
    const row =
      parent !== null && present.has(parent) ? rows.find((r) => r[0]?.stage === parent) : undefined;
    if (row !== undefined) row.push(stagePlan);
    else rows.push([stagePlan]);
  }
  return rows;
}

export function StepStrip({
  plan,
  stageRuntime,
  heading,
}: {
  plan: PlanDTO;
  stageRuntime: Record<string, StageRuntimeStatus>;
  heading: string;
}) {
  const failedIndex = plan.stage_plans.findIndex((s) => stageRuntime[s.stage]?.kind === "failed");
  const cell = (stagePlan: StagePlanDTO) => (
    <StepCell
      key={stagePlan.stage}
      stagePlan={stagePlan}
      runtime={stageRuntime[stagePlan.stage]}
      failedEarlier={failedIndex !== -1 && plan.stage_plans.indexOf(stagePlan) > failedIndex}
    />
  );

  return (
    <div className="dv-stack" style={{ gap: 8 }}>
      <span className="eyebrow">{heading}</span>
      <div className="dv-steps">
        {nest(plan.stage_plans).map((row) => {
          const head = row[0] as StagePlanDTO;
          if (row.length === 1) return cell(head);
          const label = STAGE_LABELS[head.stage] ?? head.stage;
          return (
            <div
              key={head.stage}
              className="dv-step-group"
              role="group"
              aria-label={label}
              style={{
                gridColumn: `span ${row.length}`,
                gridTemplateColumns: `repeat(${row.length}, minmax(0, 1fr))`,
              }}
            >
              {row.map(cell)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
