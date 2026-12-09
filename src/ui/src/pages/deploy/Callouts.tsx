import { Alert } from "../../components/ui/Alert";
import type { Comparison, DriftedField } from "./comparison";
import { FOCUS_RING } from "./ui";
import { stageBlocked, stageWillRun, type PlanDTO } from "../../types";

function DriftWarning({
  drifted,
  onReveal,
}: {
  drifted: DriftedField[];
  onReveal: ((field: DriftedField) => void) | undefined;
}) {
  const where = [
    drifted.some((field) => field.source === "etsy") && "on Etsy",
    drifted.some((field) => field.source === "printify") && "in Printify",
  ]
    .filter(Boolean)
    .join(" and ");
  const count = drifted.length;

  return (
    <Alert tone="info" className="items-center [@media(max-width:820px)]:flex-wrap">
      <div className="min-w-0 flex-1 [@media(max-width:820px)]:basis-[calc(100%-30px)]">
        <strong>This listing has drifted from what&rsquo;s {where}.</strong> {count}{" "}
        {count === 1 ? "field" : "fields"} changed there since your last apply. Apply will set{" "}
        {count === 1 ? "it" : "them"} back.
      </div>
      {onReveal && (
        <div className="flex flex-wrap justify-end gap-[6px] [@media(max-width:820px)]:basis-full [@media(max-width:820px)]:justify-start">
          {drifted.map((field) => (
            <button
              key={field.key}
              type="button"
              className={`cursor-pointer rounded-pill border border-accent-300 [background:var(--color-neutral-100)] px-[10px] py-[3px] font-[inherit] text-sm leading-[inherit] font-semibold [font-variant:inherit] whitespace-nowrap text-accent-800 hover:[background:var(--color-accent-200)] ${FOCUS_RING}`}
              onClick={() => onReveal(field)}
            >
              {field.label}
            </button>
          ))}
        </div>
      )}
    </Alert>
  );
}

function PlacementConflicts({
  moved,
  onUsePrintify,
}: {
  moved: DriftedField[];
  onUsePrintify: ((field: DriftedField) => void) | undefined;
}) {
  return moved.map((field) => (
    <Alert key={field.key} tone="info">
      {" "}
      <div>
        <strong>The design was moved in Printify.</strong> Printify has it at {field.live}, but this
        listing pins it at {field.after}. Apply will move it back to the listing&rsquo;s placement.
        {onUsePrintify && (
          <div className="alert__remedy">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => onUsePrintify(field)}
            >
              Use Printify&rsquo;s placement
            </button>
          </div>
        )}
      </div>
    </Alert>
  ));
}

/** The plan's first line for a custom listing whose draft was deleted on Etsy. */
export const DELETED_ON_ETSY = "This listing was deleted on Etsy.";

export type Relink = "recreate" | "unlink";

/** A listing-wide refusal blocks every stage with the same words: shown once. */
function distinctBlocks(blocked: PlanDTO["stage_plans"]): { stage: string; lines: string[] }[] {
  const seen = new Set<string>();
  return blocked.flatMap((stagePlan) => {
    const message = stageBlocked(stagePlan) ?? "";
    if (seen.has(message)) return [];
    seen.add(message);
    return [{ stage: stagePlan.stage, lines: message.split("\n") }];
  });
}

export function Callouts({
  plan,
  comparison,
  applied,
  onRevealDrift,
  onUsePrintifyPlacement,
  onRelink,
}: {
  plan: PlanDTO;
  comparison: Comparison;
  applied: boolean;
  onRevealDrift?: (field: DriftedField) => void;
  /** Pins Printify's placement in the listing, so apply leaves the design where it is. */
  onUsePrintifyPlacement?: (field: DriftedField) => void;
  /** **Create it again** or **Unlink**, for a listing deleted on Etsy. */
  onRelink?: (choice: Relink) => void;
}) {
  const hasWork = plan.stage_plans.some(stageWillRun);
  const blocked = plan.stage_plans.filter((stage) => stageBlocked(stage) !== null);
  const { drifted } = comparison;
  const moved = drifted.filter((field) => field.placement);
  const otherDrift = drifted.filter((field) => !field.placement);

  if (applied) {
    return (
      <Alert tone="ok">
        {" "}
        <div>
          <strong>Deployed.</strong> Printify and Etsy now match this listing, and the plan has been
          used up. Go back to keep editing.
        </div>
      </Alert>
    );
  }

  if (!hasWork && blocked.length === 0) {
    return (
      <Alert tone="ok">
        {" "}
        <div>
          <strong>Nothing to deploy.</strong> The plan found Printify and Etsy already match this
          listing, and nothing has changed on either since the last apply.
        </div>
      </Alert>
    );
  }

  return (
    <div className="grid gap-[14px]">
      {hasWork ? (
        <div className="flex flex-wrap gap-y-[10px] gap-x-[20px] items-center [&_h2]:text-lg [&_h2]:m-0">
          <h2>Apply will change what buyers see</h2>
          <div className="flex flex-wrap gap-[6px]">
            {comparison.impacts.map((tag) => (
              <span key={tag} className="tag tag-accent">
                {tag}
              </span>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-y-[10px] gap-x-[20px] items-center [&_h2]:text-lg [&_h2]:m-0">
          <h2>This deploy can&rsquo;t go ahead yet</h2>
        </div>
      )}

      {distinctBlocks(blocked).map(({ stage, lines }) => (
        <Alert key={stage} tone="danger">
          {" "}
          <div>
            <strong>{lines[0]}</strong>
            {lines.length > 1 && <div className="alert__remedy">{lines.slice(1).join(" ")}</div>}
            {lines[0] === DELETED_ON_ETSY && onRelink && (
              <div className="alert__actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onRelink("recreate")}
                >
                  Create it again
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => onRelink("unlink")}
                >
                  Unlink
                </button>
              </div>
            )}
          </div>
        </Alert>
      ))}

      {otherDrift.length > 0 && <DriftWarning drifted={otherDrift} onReveal={onRevealDrift} />}
      <PlacementConflicts moved={moved} onUsePrintify={onUsePrintifyPlacement} />
    </div>
  );
}
