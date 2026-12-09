import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { etsyListingUrl } from "../../components/openOn";
import type { RunOverview, RunResult } from "../../types";
import {
  resultHeadline,
  resultNeedsAttention,
  resultTone,
  type BatchStage,
} from "./batchDeployView";
import { Alert } from "../../components/ui/Alert";
import { Spinner } from "../../components/ui/Spinner";
import { PLANNING } from "../deploy/ui";

/** A footer action, a size up from a plain button. */
const BIG = "px-[20px] py-[11px] text-base";

function countLabel(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function BatchResultCallout({ result }: { result: RunResult }) {
  return (
    <Alert tone={resultTone(result)} role={resultNeedsAttention(result) ? "alert" : "status"}>
      <strong>{resultHeadline(result)}</strong>
      <p>
        {countLabel(result.succeeded, "listing")} succeeded
        {result.failed > 0 && ` · ${countLabel(result.failed, "listing")} failed`}
        {result.stale > 0 && ` · ${countLabel(result.stale, "listing")} stale`}
        {result.blocked > 0 && ` · ${countLabel(result.blocked, "listing")} blocked`}
      </p>
    </Alert>
  );
}

export function ReviewSummary({
  affected,
  counts,
  readyPreviews,
  requiredPreviews,
}: {
  affected: number;
  counts: RunOverview["counts"];
  readyPreviews: number;
  requiredPreviews: number;
}) {
  return (
    <section
      className="flex [align-items:end] justify-between gap-4 rounded-sm border border-divider bg-neutral-100 p-4 [&_h2]:[margin:var(--space-1)_0_0] [&_h2]:text-xl [&_p]:m-0 [&_p]:text-md [&_p]:text-ink-soft phone:flex-col phone:items-start phone:p-3"
      aria-labelledby="batch-review-heading"
    >
      <div>
        <span className="eyebrow">Authoritative review</span>
        <h2 id="batch-review-heading">{affected} affected listings</h2>
        <p>
          {counts.add} to add · {counts.edit} to edit · {counts.remove} to remove
        </p>
      </div>
      <span className="text-md whitespace-nowrap text-ink-soft tabular-nums phone:whitespace-normal">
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
      <button type="button" className={`btn btn-primary ${BIG}`} disabled>
        Applying…
      </button>
    );
  }
  if (planningFailed || planAgain || stage === "applied") {
    return (
      <button type="button" className={`btn btn-primary ${BIG}`} onClick={onPlanAgain}>
        {planningFailed ? "Try again" : "Plan again"}
      </button>
    );
  }
  const plural = runnableCount === 1 ? "" : "s";
  return (
    <button
      type="button"
      className={`btn btn-primary ${BIG}`}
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
    <div className={PLANNING} role="status">
      <Spinner />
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
        <button type="button" className={`btn btn-ghost ${BIG}`} onClick={onPlanAgain}>
          Plan again
        </button>
      )
    );
  }
  return (
    <>
      <button type="button" className={`btn btn-secondary ${BIG}`} onClick={onBack}>
        {back}
      </button>
      {stage === "applied" && etsyListingId !== null && (
        <a
          className={`btn btn-primary ${BIG} inline-flex items-center gap-[9px] no-underline`}
          href={etsyListingUrl(etsyListingId)}
          target="_blank"
          rel="noreferrer"
        >
          <span
            className="row-menu__badge [background:var(--color-bg)] text-[#f1641e]"
            aria-hidden="true"
          >
            E
          </span>
          Open on Etsy
          <ArrowSquareOutIcon className="h-[15px] w-[15px]" weight="bold" aria-hidden="true" />
        </a>
      )}
    </>
  );
}
