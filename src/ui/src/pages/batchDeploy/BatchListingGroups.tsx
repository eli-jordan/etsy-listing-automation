import { buildComparison } from "../deploy/comparison";
import type { BatchListingState } from "./batchDeployState";
import { GROUP_LABELS } from "./batchDeployView";
import { Spinner } from "../../components/ui/Spinner";
import { EmptyState } from "../../components/ui/EmptyState";

function ListingRow({
  listing,
  onOpenListing,
}: {
  listing: BatchListingState;
  onOpenListing: (listing: string) => void;
}) {
  const { group, status } = listing;
  const plan = listing.plan ?? listing.reviewedPlan;
  const impacts = plan === null ? [] : buildComparison(plan).impacts;
  const summary = listing.planFailure ?? (impacts.length > 0 ? impacts.join(" · ") : status);

  return (
    <button
      type="button"
      className={`batch-listing-row batch-listing-row--${group}`}
      aria-label={`${listing.listing}: ${status}`}
      onClick={() => onOpenListing(listing.listing)}
    >
      <span className="batch-listing-row__copy">
        <strong>{listing.listing}</strong>
        <span className="batch-listing-row__summary">{summary}</span>
      </span>
      <span className="inline-flex flex-none items-center gap-2 text-ink-soft text-sm [font-variant-numeric:tabular-nums] whitespace-nowrap">
        {listing.checkingStage !== null && <Spinner />}
        <span>{status}</span>
        <span aria-hidden="true">→</span>
      </span>
    </button>
  );
}

export function BatchListingGroups({
  listings,
  onOpenListing,
}: {
  listings: readonly BatchListingState[];
  onOpenListing: (listing: string) => void;
}) {
  const groups = (Object.keys(GROUP_LABELS) as BatchListingState["group"][]).map((group) => ({
    group,
    listings: listings.filter((listing) => listing.group === group),
  }));

  return (
    <div className="batch-listing-groups">
      {groups.map(({ group, listings: groupListings }) => (
        <section
          key={group}
          className="grid gap-2 [&_h2]:m-0 [&_h2]:text-lg"
          aria-labelledby={`batch-group-${group}`}
        >
          <h2 id={`batch-group-${group}`}>
            {GROUP_LABELS[group]} <span className="page-head__meta">· {groupListings.length}</span>
          </h2>
          {groupListings.length > 0 ? (
            <div className="grid gap-2">
              {groupListings.map((listing) => (
                <ListingRow key={listing.listing} listing={listing} onOpenListing={onOpenListing} />
              ))}
            </div>
          ) : (
            <EmptyState>None</EmptyState>
          )}
        </section>
      ))}
    </div>
  );
}
