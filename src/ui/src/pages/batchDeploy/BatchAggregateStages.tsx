import { STAGE_LABELS, type StageOverview } from "../../types";
import { STEP, STEP_TOP, STEPS, stepName, stepWhy } from "../deploy/ui";

/** Six stages across, three on a narrow window and two on a phone. The phone's is important:
 * the arbitrary 1000px query sorts after phone: and a sideways phone can be wider than 700px. */
const STRIP = `${STEPS} grid-cols-[repeat(6,minmax(130px,1fr))] [@media(max-width:1000px)]:grid-cols-[repeat(3,minmax(140px,1fr))] phone:grid-cols-[repeat(2,minmax(0,1fr))]!`;

const ICON =
  "inline-flex h-4 w-4 items-center justify-center rounded-[50%] border-2 text-sm leading-[1] font-bold";
/** Each stage state's ring, and its cell's tint. */
const TONE: Record<StageOverview["state"], { icon: string; cell: string }> = {
  done: { icon: "border-accent-2 text-accent-2-800", cell: "bg-accent-2-100" },
  failed: { icon: "border-danger text-danger-700", cell: "bg-[var(--dv-danger-bg)]" },
  running: { icon: "", cell: "bg-accent-100" },
  queued: { icon: "border-accent text-accent-800", cell: "" },
};
const MARKS: Partial<Record<StageOverview["state"], string>> = { done: "✓", failed: "!" };

function StageIcon({ state }: { state: StageOverview["state"] }) {
  if (state === "running") return <span className="dv-spinner" aria-hidden="true" />;
  return (
    <span className={`${ICON} ${TONE[state].icon}`} aria-hidden="true">
      {MARKS[state] ?? "›"}
    </span>
  );
}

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
      className={`${STEP} min-w-0 ${TONE[stage.state].cell} phone:grid-cols-[minmax(0,1fr)_auto] phone:items-center phone:gap-x-2 phone:p-[10px]`}
    >
      <div className={`${STEP_TOP} phone:min-w-0`}>
        <StageIcon state={stage.state} />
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
        <p className="m-0 text-md text-ink-soft">No stages were returned by the plan.</p>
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
