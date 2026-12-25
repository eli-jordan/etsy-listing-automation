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
  batch: "Not changed.",
  listing: "Not kept.",
  ask: "Not asked again.",
  tag: "Not added:",
  untag: "Not taken out:",
};
const ELSEWHERE: Record<Deed, string> = {
  approve: "wasn't approved.",
  unapprove: "is still approved.",
  flag: "wasn't flagged.",
  unflag: "is still flagged.",
  batch: "wasn't changed.",
  listing: "still waits for your answer.",
  ask: "is still settled.",
  tag: "didn't get",
  untag: "still has",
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
  const { row, name, deed, of, why } = first;
  const isHere = row === at.row;
  const did = isHere ? HERE[deed] : `${words(name)} ${ELSEWHERE[deed]}`;
  const what = of ? `${did} ${of}.` : did;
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

const OVER =
  "absolute right-0 bottom-full z-1 mb-[6px] max-w-full rounded-[10px] px-[14px] py-[7px] [background:var(--color-neutral-100)] [box-shadow:var(--shadow-md)]";

interface Saying {
  says: string | null;
  onUndo?: () => void;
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
    <span title={children} className="line-clamp-2 leading-[1.3] whitespace-normal">
      {children}
    </span>
  );

/** What holds this listing back, its last answer or the last approval, with what Undo takes back. */
function noteOf(
  applies: Case,
  listing: ReviewListing,
  { last, approve, answeredOn, settle }: Reviewing,
  once: (act: () => void) => void,
  onGo: (row: string) => void,
): Saying {
  const says = besideOf(applies);
  const unapprove = (which: ReviewListing) => () => {
    approve(which, false);
    onGo(which.row);
  };
  if (applies.is === "approved") return { says, onUndo: unapprove(listing) };
  if (applies.is === "words") return { says };
  // An image that didn't load says so in its own place too.
  if (says !== null && applies.is !== "unloaded") return { says };
  const answer = answeredOn(listing);
  if (answer && applies.is !== "asks")
    return {
      says: answer.state === "kept" ? `${answer.name} kept` : `Using ${answer.name}`,
      // Where a second press on the question lands.
      onUndo: () => once(() => settle(listing, answer, "ask")),
    };
  return last ? { says: `${words(last.name)} approved`, onUndo: unapprove(last) } : { says };
}

/** What stands beside the main button: a press that failed, else what holds the listing back, else
 * the last answer or approval with the way to take it back. A question leaves no room beside it, so
 * then it is over that. */
export function Note({
  applies,
  listing,
  reviewing,
  isWriting,
  once,
  onGo,
  onSkip,
}: {
  applies: Case;
  listing: ReviewListing;
  reviewing: Reviewing;
  /** The cursor is in the title or the lead: nothing else asks to be read. */
  isWriting: boolean;
  once: (act: () => void) => void;
  onGo: (row: string) => void;
  /** Goes on from a listing whose words have to be written first. */
  onSkip: () => void;
}) {
  const { refusals, review } = reviewing;
  const here = refusals.filter(({ row }) => row === listing.row);
  const failed = here.length > 0 ? here : refusals;
  const { says, onUndo } = noteOf(applies, listing, reviewing, once, onGo);
  if (isWriting) return null;
  const isEmpty = failed.length === 0 && says === null;
  const over = applies.is === "asks" && !isEmpty ? OVER : "contents";
  return (
    <div className={over}>
      <Failed refusals={failed} at={listing} listings={review.listings} onGo={onGo} />
      <p role="status" className="m-0 flex min-w-0 items-center gap-[8px] text-ink-muted">
        {failed.length === 0 &&
          (onUndo ? <Undo says={says} onUndo={onUndo} /> : <Says>{says}</Says>)}
      </p>
      {applies.is === "words" && (
        <button type="button" className="btn-link" onClick={onSkip}>
          Skip for now
        </button>
      )}
    </div>
  );
}
