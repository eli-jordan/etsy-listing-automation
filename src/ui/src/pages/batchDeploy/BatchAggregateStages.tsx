import { STAGE_LABELS, type StageOverview } from "../../types";
import { StateIcon, type StepState } from "../../components/ui/StateIcon";
import { EmptyState } from "../../components/ui/EmptyState";
import { STEP, STEP_TOP, STEPS, stepName, stepWhy } from "../deploy/ui";

/** Six stages across, three on a narrow window and two on a phone. The phone's is important:
 * the arbitrary 1000px query sorts after phone: and a sideways phone can be wider than 700px. */
const STRIP = `${STEPS} grid-cols-[repeat(6,minmax(130px,1fr))] [@media(max-width:1000px)]:grid-cols-[repeat(3,minmax(140px,1fr))] phone:grid-cols-[repeat(2,minmax(0,1fr))]!`;

const ICON: Record<StageOverview["state"], StepState> = {
  queued: "todo",
  running: "running",
  done: "done",
  failed: "failed",
};
/** Each stage state's cell tint. */
const CELL: Record<StageOverview["state"], string> = {
  done: "bg-accent-2-100",
  failed: "bg-[var(--dv-danger-bg)]",
  running: "bg-accent-100",
  queued: "",
};

function stageWhy({ total, state }: StageOverview): string {
  if (total === 0) return "No listings will run";
  if (state === "done") return "All listings done";
  return `${total} listing${total === 1 ? "" : "s"} will run`;
}

function StageFocus({
  stage,
  onOpenListing,
}: {
  stage: StageOverview;
  onOpenListing: (listing: string) => void;
}) {
  const running = stage.running_listing;
  const focus = running ?? stage.attention_listing;
  if (focus === null) {
    return <div className={`${stepWhy(false)} phone:col-span-full`}>{stageWhy(stage)}</div>;
  }
  return (
    <button
      type="button"
      className="justify-start p-0 [border:0] [background:transparent] text-left text-accent-800 [font:700_11.5px/1.3_var(--font-body)] hover:text-accent-600 phone:col-span-full"
      onClick={() => onOpenListing(focus)}
    >
      {`${running === null ? "Attention" : "Running"} · `}
      {focus} →
    </button>
  );
}

function AggregateStage({
  stage,
  onOpenListing,
}: {
  stage: StageOverview;
  onOpenListing: (listing: string) => void;
}) {
  return (
    <div
      className={`${STEP} min-w-0 ${CELL[stage.state]} phone:grid-cols-[minmax(0,1fr)_auto] phone:items-center phone:gap-x-2 phone:p-[10px]`}
    >
      <div className={`${STEP_TOP} phone:min-w-0`}>
        <StateIcon state={ICON[stage.state]} />
        <span className={stepName(false)}>{STAGE_LABELS[stage.stage] ?? stage.stage}</span>
      </div>
      <div className="mt-1 text-lg leading-[1] font-bold tabular-nums phone:text-base">
        {stage.completed}/{stage.total}
      </div>
      <StageFocus stage={stage} onOpenListing={onOpenListing} />
    </div>
  );
}

export function BatchAggregateStages({
  stages,
  onOpenListing,
}: {
  stages: readonly StageOverview[];
  onOpenListing: (listing: string) => void;
}) {
  return (
    <section className="grid gap-2" aria-labelledby="batch-aggregate-heading">
      <span id="batch-aggregate-heading" className="eyebrow">
        Overall run stages
      </span>
      {stages.length === 0 ? (
        <EmptyState>No stages were returned by the plan.</EmptyState>
      ) : (
        <div className={STRIP}>
          {stages.map((stage) => (
            <AggregateStage key={stage.stage} stage={stage} onOpenListing={onOpenListing} />
          ))}
        </div>
      )}
    </section>
  );
}
