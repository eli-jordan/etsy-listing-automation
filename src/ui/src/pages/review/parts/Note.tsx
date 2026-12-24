import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import type { ReviewListing } from "../../../api/batches";
import { ErrorText } from "../../../components/ui/ErrorText";
import { words } from "../../../words";
import { besideOf, type Case } from "../reviewRules";
import type { Deed, Refusal, Reviewing } from "../useReview";

const HERE: Record<Deed, string> = {
  approve: "Not approved.",
  unapprove: "Still approved.",
  flag: "Not flagged.",
  unflag: "Still flagged.",
};
const ELSEWHERE: Record<Deed, string> = {
  approve: "wasn't approved.",
  unapprove: "is still approved.",
  flag: "wasn't flagged.",
  unflag: "is still flagged.",
};

/** A press that failed: on this listing, or on one the seller has gone on from, with the way back
 * to it unless it has left the batch. */
function Failed({
  refusals: [first, ...others],
  at,
  listings,
  onGo,
}: {
  refusals: readonly Refusal[];
  at: ReviewListing;
  listings: readonly ReviewListing[];
  onGo: (row: string) => void;
}) {
  if (!first) return null;
  const { row, name, deed, why } = first;
  const isHere = row === at.row;
  const what = isHere ? HERE[deed] : `${words(name)} ${ELSEWHERE[deed]}`;
  const more = others.length > 0 ? ` ${others.length} more failed too.` : "";
  const says = `${what} ${why.replace(/[^.!?]$/, "$&.")}${more}`;
  return (
    <ErrorText className="flex min-w-0 items-center gap-[8px] leading-[1.3]">
      <span title={says} className="line-clamp-3 whitespace-normal">
        {says}
      </span>
      {!isHere && listings.some((listing) => listing.row === row) && (
        <button type="button" className="btn-link" onClick={() => onGo(row)}>
          Go back
        </button>
      )}
    </ErrorText>
  );
}

/** What holds this listing back, or the last approval, with whose approval Undo takes back. */
function noteOf(applies: Case, listing: ReviewListing, last: ReviewListing | undefined) {
  const beside = besideOf(applies);
  if (applies.is === "approved") return { says: beside, undo: listing };
  // An image that didn't load says so in its own place too, and the way back lasts eight seconds.
  if (last && (beside === null || applies.is === "unloaded"))
    return { says: `${words(last.name)} approved`, undo: last };
  return { says: beside, undo: undefined };
}

function Undo({ says, onUndo }: { says: string | null; onUndo: () => void }) {
  return (
    <>
      <CheckIcon weight="bold" className="flex-none text-accent-2-700" aria-hidden="true" />
      <Says>{says}</Says>
      <button type="button" className="btn-link ml-[4px]" onClick={onUndo}>
        Undo
      </button>
    </>
  );
}

const Says = ({ children }: { children: string | null }) =>
  children && (
    <span title={children} className="truncate">
      {children}
    </span>
  );

/** What stands beside the main button: a press that failed, else what holds the listing back, else
 * the last approval with the way to take it back. */
export function Note({
  applies,
  listing,
  reviewing: { review, refusals, last, approve },
  onGo,
}: {
  applies: Case;
  listing: ReviewListing;
  reviewing: Reviewing;
  onGo: (row: string) => void;
}) {
  const here = refusals.filter(({ row }) => row === listing.row);
  const failed = here.length > 0 ? here : refusals;
  const { says, undo } = noteOf(applies, listing, last);
  return (
    <>
      <Failed refusals={failed} at={listing} listings={review.listings} onGo={onGo} />
      <p role="status" className="m-0 flex min-w-0 items-center gap-[8px] text-ink-muted">
        {failed.length === 0 &&
          (undo ? (
            <Undo
              says={says}
              onUndo={() => {
                approve(undo, false);
                onGo(undo.row);
              }}
            />
          ) : (
            <Says>{says}</Says>
          ))}
      </p>
    </>
  );
}
