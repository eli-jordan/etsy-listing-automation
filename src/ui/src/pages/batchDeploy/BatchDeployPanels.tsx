import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { etsyListingUrl } from "../../components/openOn";
import type { BatchResult } from "./batchDeployPresentation";
import {
  resultHeadline,
  resultNeedsAttention,
  resultTone,
  type BatchStage,
} from "./batchDeployView";

function countLabel(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function BatchResultCallout({ result }: { result: BatchResult }) {
  return (
    <div
      className={`dv-callout dv-callout--${resultTone(result)}`}
      role={resultNeedsAttention(result) ? "alert" : "status"}
    >
      <strong>{resultHeadline(result)}</strong>
      <p>
        {countLabel(result.succeeded.length, "listing")} succeeded
        {result.failed.length > 0 && ` · ${countLabel(result.failed.length, "listing")} failed`}
        {result.stale.length > 0 && ` · ${countLabel(result.stale.length, "listing")} stale`}
        {result.blocked.length > 0 && ` · ${countLabel(result.blocked.length, "listing")} blocked`}
      </p>
    </div>
  );
}

export function ReviewSummary({
  affected,
  counts,
  readyPreviews,
  requiredPreviews,
}: {
  affected: number;
  counts: { add: number; edit: number; remove: number };
  readyPreviews: number;
  requiredPreviews: number;
}) {
  return (
    <section className="batch-review-summary" aria-labelledby="batch-review-heading">
      <div>
        <span className="dv-eyebrow">Authoritative review</span>
        <h2 id="batch-review-heading">{affected} affected listings</h2>
        <p>
          {counts.add} to add · {counts.edit} to edit · {counts.remove} to remove
        </p>
      </div>
      <span className="batch-review-summary__previews">
        {requiredPreviews === 0
          ? "All required previews ready"
          : `${readyPreviews} of ${requiredPreviews} previews ready`}
      </span>
    </section>
  );
}

export function FooterAction({
  stage,
  planningFailed,
  planAgain,
  applyDisabled,
  runnableCount,
  previewsReady,
  onPlanAgain,
  onApply,
}: {
  stage: BatchStage;
  planningFailed: boolean;
  /** Nothing to apply, or the plan was cancelled: only planning again moves on. */
  planAgain: boolean;
  applyDisabled: boolean;
  runnableCount: number;
  previewsReady: boolean;
  onPlanAgain: () => void;
  onApply: () => void;
}) {
  if (stage === "applying") {
    return (
      <button type="button" className="btn btn-primary dv-big" disabled>
        Applying…
      </button>
    );
  }
  if (planningFailed || planAgain || stage === "applied") {
    return (
      <button type="button" className="btn btn-primary dv-big" onClick={onPlanAgain}>
        {planningFailed ? "Try again" : "Plan again"}
      </button>
    );
  }
  const plural = runnableCount === 1 ? "" : "s";
  return (
    <button
      type="button"
      className="btn btn-primary dv-big"
      disabled={applyDisabled}
      onClick={onApply}
      aria-label={`Apply ${runnableCount} listing${plural}`}
      title={
        previewsReady
          ? "Applying reviewed plans is the next step"
          : "Preview images before applying"
      }
    >
      Apply {runnableCount} listing{plural}
    </button>
  );
}

export function PlanningNote({
  title,
  across,
  heldForBackup,
}: {
  title: string;
  across: string;
  heldForBackup: boolean;
}) {
  return (
    <div className="dv-planning" role="status">
      <span className="dv-spinner" aria-hidden="true" />
      {heldForBackup ? (
        <div>
          <h2>Waiting for backup</h2>
          <p>
            A workspace backup is running. This plan starts as soon as it finishes. Nothing is
            written yet.
          </p>
        </div>
      ) : (
        <div>
          <h2>{title}</h2>
          <p>
            Reading Printify and Etsy to work out what apply would change {across}. Nothing is
            written yet.
          </p>
        </div>
      )}
    </div>
  );
}

/** A listing deploy's own actions beside Apply, since its drawer covers the page's Back:
 * plan again while reviewing; otherwise Back, and once applied the listing on Etsy. */
export function ListingDeployActions({
  stage,
  planAgain,
  back,
  etsyListingId,
  onPlanAgain,
  onBack,
}: {
  stage: BatchStage;
  planAgain: boolean;
  back: string;
  etsyListingId: number | null;
  onPlanAgain: () => void;
  onBack: () => void;
}) {
  if (stage === "review") {
    return (
      planAgain && (
        <button type="button" className="btn btn-ghost dv-big" onClick={onPlanAgain}>
          Plan again
        </button>
      )
    );
  }
  return (
    <>
      <button type="button" className="btn btn-secondary dv-big" onClick={onBack}>
        {back}
      </button>
      {stage === "applied" && etsyListingId !== null && (
        <a
          className="btn btn-primary dv-big dv-open-etsy"
          href={etsyListingUrl(etsyListingId)}
          target="_blank"
          rel="noreferrer"
        >
          <span className="row-menu__badge dv-open-etsy__badge" aria-hidden="true">
            E
          </span>
          Open on Etsy
          <ArrowSquareOutIcon className="dv-open-etsy__ext" weight="bold" aria-hidden="true" />
        </a>
      )}
    </>
  );
}
