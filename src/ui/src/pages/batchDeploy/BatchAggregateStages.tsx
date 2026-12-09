import { STAGE_LABELS, type StageOverview } from "../../types";

function StageIcon({ state }: { state: StageOverview["state"] }) {
  if (state === "running") return <span className="dv-spinner" aria-hidden="true" />;
  if (state === "done")
    return (
      <span className="batch-stage__icon" aria-hidden="true">
        ✓
      </span>
    );
  if (state === "failed")
    return (
      <span className="batch-stage__icon" aria-hidden="true">
        !
      </span>
    );
  return (
    <span className="batch-stage__icon" aria-hidden="true">
      ›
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
  if (focus === null) return <div className="dv-step__why">{stageWhy(stage)}</div>;
  return (
    <button type="button" className="batch-stage__current" onClick={() => onOpenListing(focus)}>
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
    <div className={`dv-step batch-stage batch-stage--${stage.state}`}>
      <div className="dv-step__top">
        <StageIcon state={stage.state} />
        <span className="dv-step__name">{STAGE_LABELS[stage.stage] ?? stage.stage}</span>
      </div>
      <div className="batch-stage__count tabular-nums">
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
        <p className="batch-aggregate__empty">No stages were returned by the plan.</p>
      ) : (
        <div className="dv-steps batch-aggregate__steps">
          {stages.map((stage) => (
            <AggregateStage key={stage.stage} stage={stage} onOpenListing={onOpenListing} />
          ))}
        </div>
      )}
    </section>
  );
}
