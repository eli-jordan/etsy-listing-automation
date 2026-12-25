import { type ReactNode, useCallback, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { type BatchReview, reviewQuery } from "../../api/batches";
import { EmptyState, LoadingLine } from "../../components/ui/EmptyState";
import { ErrorText } from "../../components/ui/ErrorText";
import { BackLink } from "../../components/ui/PageHead";
import { PHONE_LANDSCAPE_QUERY, useMedia } from "../../phone/usePhone";
import { loadFailure, useData } from "../../shell/query";
import { usePageUsable } from "../../telemetry/usable";
import { LaptopReview } from "./laptop/LaptopReview";
import { firstWaiting } from "./reviewRules";
import { useReview } from "./useReview";

/** Where there is no room for the two columns, which a phone's width isn't the only one of. */
const NARROW_QUERY = `(width < 940px), ${PHONE_LANDSCAPE_QUERY}`;

const DRAFTING_POLL_MS = 5_000;

/** What the page says when it has no listing to show. */
function Notice({
  title,
  batchUrl,
  action,
  children,
}: {
  title: string;
  batchUrl: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="p-6">
      <EmptyState
        title={title}
        action={
          <span className="mt-[8px] flex gap-[8px]">
            {action}
            <Link to={batchUrl} className="btn btn-secondary">
              Back to the batch
            </Link>
          </span>
        }
      >
        {children}
      </EmptyState>
    </div>
  );
}

function NothingYet({ drafting, batchUrl }: { drafting: number; batchUrl: string }) {
  if (drafting === 0)
    return (
      <Notice title="Nothing to review" batchUrl={batchUrl}>
        This batch has no listings.
      </Notice>
    );
  return (
    <Notice title="Nothing to review yet" batchUrl={batchUrl}>
      {drafting} {drafting === 1 ? "is" : "are"} being drafted.
    </Notice>
  );
}

/** The listing the address names, or where the address goes instead. */
function Opened({
  id,
  served,
  row,
  batchUrl,
}: {
  id: string;
  /** As the server has it. */
  served: BatchReview;
  row: string | undefined;
  batchUrl: string;
}) {
  const navigate = useNavigate();
  const reviewing = useReview(id, served);
  const { leave } = reviewing;
  const { listings, drafting } = reviewing.review;
  const at = listings.findIndex((listing) => listing.row === row);
  const listing = listings[at];
  const [seen, setSeen] = useState({ row, at });
  if (listing && (seen.row !== row || seen.at !== at)) setSeen({ row, at });

  // Replaces the address, so Back leaves the review. At once, so the listing is in the frame
  // after the press.
  const go = useCallback(
    (next: string) => {
      if (next === row) return;
      if (row !== undefined) leave(row);
      void navigate(`${batchUrl}/review/${next}`, { replace: true, flushSync: true });
    },
    [navigate, batchUrl, row, leave],
  );

  if (listing)
    return (
      <LaptopReview reviewing={reviewing} at={at} listing={listing} batchUrl={batchUrl} onGo={go} />
    );
  if (row === "end") return <Navigate to={batchUrl} replace />;
  if (listings.length === 0) return <NothingYet drafting={drafting} batchUrl={batchUrl} />;
  if (row === undefined)
    return <Navigate to={`${batchUrl}/review/${firstWaiting(listings)?.row ?? "end"}`} replace />;
  // It was here and has left the batch: the one in its place, or the last.
  const next =
    seen.row === row && seen.at >= 0 ? (listings[seen.at] ?? listings.at(-1)) : undefined;
  if (next) return <Navigate to={`${batchUrl}/review/${next.row}`} replace />;
  return (
    <Notice
      title="That listing isn't in this batch"
      batchUrl={batchUrl}
      action={
        <Link to={`${batchUrl}/review`} className="btn btn-primary">
          Review the batch
        </Link>
      }
    />
  );
}

/** The listings of a batch one after another, to look at each before it goes to Etsy. */
export function ReviewPage() {
  const { id = "", row } = useParams();
  const isNarrow = useMedia(NARROW_QUERY);
  const read = useData({
    ...reviewQuery(id),
    refetchInterval: ({ state }) => (state.data?.drafting ? DRAFTING_POLL_MS : false),
  });
  const batchUrl = `/batches/${encodeURIComponent(id)}`;
  usePageUsable(isNarrow || read.data !== undefined);

  if (isNarrow)
    return <Notice title="The review needs a wider window for now" batchUrl={batchUrl} />;
  if (read.data) return <Opened id={id} served={read.data} row={row} batchUrl={batchUrl} />;
  const failure = loadFailure(read);
  return (
    <div className="p-6">
      {failure ? (
        <>
          <BackLink crumb={{ label: "Batches", to: "/batches" }} />
          <ErrorText className="mt-[12px]">{failure}</ErrorText>
        </>
      ) : (
        <LoadingLine />
      )}
    </div>
  );
}
