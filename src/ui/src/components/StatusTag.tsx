import type { ListingStatus } from "../types";

/** Labels and colours only; the status itself is derived in
 * `core/engine/status.py`. */

const LABELS: Record<ListingStatus, string> = {
  draft: "Draft",
  deployed: "Deployed",
  live: "Live",
  dirty: "Dirty",
  "pending-delete": "Pending delete",
  "pending-retire": "Pending retire",
  inactive: "Inactive",
  expired: "Expired",
};

const CLASSES: Record<ListingStatus, string> = {
  draft: "tag tag-neutral",
  deployed: "tag tag-accent",
  live: "tag tag-accent-2",
  dirty: "tag tag-dirty",
  "pending-delete": "tag tag-dirty",
  "pending-retire": "tag tag-neutral",
  inactive: "tag tag-neutral",
  expired: "tag tag-dirty",
};

const EXPLANATIONS: Record<ListingStatus, string> = {
  draft: "Never applied, or edited since the last apply and not yet on Etsy",
  deployed: "Applied — on Etsy as a draft, not published yet",
  live: "Published on Etsy, and unchanged since the last apply",
  dirty: "Published on Etsy, but edited since the last apply",
  "pending-delete": "Marked for deletion — apply will retract remotes and wipe files",
  "pending-retire": "Marked to pause — apply will set Etsy inactive",
  inactive: "Paused on Etsy — retired by us, or paused by Etsy",
  expired: "Etsy listing expired — renewing can cost money",
};

/** A badge with its meaning shown on hover or focus, rather than as a native title, which takes a
 * second to appear and looks like the browser. `status-tag` is the editor head's phone hook. */
export const STATUS_TAG = "status-tag group/tag relative inline-flex";
export const STATUS_HINT =
  "pointer-events-none invisible absolute top-[calc(100%+6px)] left-0 z-[21] w-max max-w-[240px] rounded-sm border border-divider bg-neutral-100 p-[6px_10px] text-[12px] leading-[1.35] font-normal tracking-[0] whitespace-normal text-text normal-case opacity-0 [box-shadow:var(--shadow-md)] [transform:translateY(-3px)] [transition:opacity_0.12s_ease,transform_0.12s_ease] group-focus-within/tag:visible group-focus-within/tag:opacity-100 group-focus-within/tag:[transform:translateY(0)] group-hover/tag:visible group-hover/tag:opacity-100 group-hover/tag:[transform:translateY(0)] phone:right-0 phone:left-auto phone:max-w-[calc(100vw-(2*var(--space-3)))]";

export function StatusTag({ status }: { status: ListingStatus }) {
  return (
    <span className={STATUS_TAG}>
      <span className={CLASSES[status]}>{LABELS[status]}</span>
      <span className={STATUS_HINT} role="tooltip">
        {EXPLANATIONS[status]}
      </span>
    </span>
  );
}

export const STATUS_LABELS = LABELS;
