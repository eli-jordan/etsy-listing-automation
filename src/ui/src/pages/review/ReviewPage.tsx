import { type ComponentProps, type ReactNode, useCallback, useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { reviewQuery } from "../../api/batchReview";
import type { BatchReview, ReviewListing } from "../../api/batches";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { EmptyState, LoadingLine } from "../../components/ui/EmptyState";
import { ErrorText } from "../../components/ui/ErrorText";
import { BackLink } from "../../components/ui/PageHead";
import { onPageEntry } from "../../phone/sheetHistory";
import { PhoneLayout, REVIEW_PHONE_QUERY, useMedia } from "../../phone/usePhone";
import { loadFailure, useData } from "../../shell/query";
import { usePageUsable } from "../../telemetry/usable";
import { reviewLeaving } from "../editor/lazyEditors";
import { LaptopReview } from "./laptop/LaptopReview";
import { LastScreen } from "./laptop/LastScreen";
import { PhoneLastScreen } from "./phone/PhoneLastScreen";
import { PhoneReview } from "./phone/PhoneReview";
import { firstWaiting, hasFlag } from "./reviewRules";
import { type SeenImages, seenIn } from "./seenImages";
import { type Reviewing, useReview } from "./useReview";
import { useWords, type Wording } from "./useWords";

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

/** Asks whoever leaves the review with words that aren't saved. */
function Leaving({ asks }: { asks: Wording["asks"] }) {
  return (
    asks && (
      <ConfirmDialog
        title="Leave without saving?"
        confirmLabel="Leave"
        danger
        onConfirm={asks.proceed}
        onCancel={asks.stay}
      >
        <p className="m-0">What you wrote on this listing isn&apos;t saved.</p>
      </ConfirmDialog>
    )
  );
}

/** The batch with a listing that has left it, where that was. */
function withGone(reviewing: Reviewing, gone: ReviewListing, at: number): Reviewing {
  const { listings, ...batch } = reviewing.review;
  return {
    ...reviewing,
    review: { ...batch, listings: [...listings.slice(0, at), gone, ...listings.slice(at)] },
  };
}

/** The listing the address names and its place. Once it has left the batch it is `gone`, as it was
 * last. */
function useNamed(listings: readonly ReviewListing[], row: string | undefined) {
  const at = listings.findIndex((listing) => listing.row === row);
  const listing = listings[at];
  const [seen, setSeen] = useState({ listing, at });
  if (listing && (seen.listing !== listing || seen.at !== at)) setSeen({ listing, at });
  if (listing) return { listing, at, gone: false };
  const last = seen.listing?.row === row ? seen.listing : undefined;
  return { listing: last, at: seen.at, gone: last !== undefined };
}

/** Where the address goes when the batch has no listing it names. */
function Elsewhere({
  row,
  reviewing: {
    review: { listings, drafting },
    skipped,
  },
  after,
  batchUrl,
}: {
  row: string | undefined;
  reviewing: Reviewing;
  /** The place of the listing it named until now, or `null`. */
  after: number | null;
  batchUrl: string;
}) {
  if (listings.length === 0) return <NothingYet drafting={drafting} batchUrl={batchUrl} />;
  if (row === undefined)
    return (
      <Navigate
        to={`${batchUrl}/review/${firstWaiting(listings, skipped)?.row ?? "end"}`}
        replace
      />
    );
  // The one in its place, or the last.
  const next = after === null ? undefined : (listings[after] ?? listings.at(-1));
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

/** The batch page's address of a flagged listing, which can't name the image, as the image's own. */
function AtFlagged({ listing }: { listing: ReviewListing }) {
  const flagged = listing.images.find(({ id }) => hasFlag(listing, id));
  const search = flagged ? new URLSearchParams({ image: flagged.id }).toString() : "";
  return <Navigate to={{ search }} replace />;
}

/** A listing in the layout for the window's width. */
function Layout({
  isNarrow,
  seen,
  ...listing
}: ComponentProps<typeof LaptopReview> & { isNarrow: boolean; seen: SeenImages }) {
  return isNarrow ? <PhoneReview {...listing} seen={seen} /> : <LaptopReview {...listing} />;
}

/** The listing the address names, or where the address goes instead. */
function Opened({
  id,
  served,
  row,
  batchUrl,
  isNarrow,
}: {
  id: string;
  /** As the server has it. */
  served: BatchReview;
  row: string | undefined;
  batchUrl: string;
  isNarrow: boolean;
}) {
  const navigate = useNavigate();
  const reviewing = useReview(id, served, { keepsLast: isNarrow, anew: row === undefined });
  const seen = seenIn(id);
  const { review, leave, saveWords } = reviewing;
  const { listing, at, gone } = useNamed(review.listings, row);

  // Replaces the address, so Back leaves the review. At once, so the listing is in the frame
  // after the press.
  const go = useCallback(
    (next: string) => {
      if (next === row) return;
      onPageEntry(() => {
        if (row !== undefined) leave(row);
        void navigate(`${batchUrl}/review/${next}`, { replace: true, flushSync: true });
      });
    },
    [navigate, batchUrl, row, leave],
  );
  const asksForFlagged = useSearchParams()[0].has("flagged");
  // Kept here, so a window made narrow for a moment loses no words.
  const wording = useWords(listing, saveWords, go);

  const end = { reviewing, batchUrl, onGo: go };
  function page() {
    if (row === "end" && review.listings.length > 0)
      return isNarrow ? <PhoneLastScreen {...end} seen={seen} /> : <LastScreen {...end} />;
    if (!listing || (gone && !wording.isUnsaved))
      return (
        <Elsewhere row={row} reviewing={reviewing} after={gone ? at : null} batchUrl={batchUrl} />
      );
    if (asksForFlagged) return <AtFlagged listing={listing} />;
    return (
      <Layout
        isNarrow={isNarrow}
        seen={seen}
        reviewing={gone ? withGone(reviewing, listing, at) : reviewing}
        wording={wording}
        at={at}
        listing={listing}
        batchUrl={batchUrl}
        onGo={wording.leave}
      />
    );
  }
  return (
    <>
      <PhoneLayout value={isNarrow}>{page()}</PhoneLayout>
      <Leaving asks={wording.asks} />
    </>
  );
}

/** The listings of a batch one after another, to look at each before it goes to Etsy. */
export function ReviewPage() {
  const { id = "", row } = useParams();
  const isNarrow = useMedia(REVIEW_PHONE_QUERY);
  const read = useData({
    ...reviewQuery(id),
    refetchInterval: ({ state }) => (state.data?.drafting ? DRAFTING_POLL_MS : false),
  });
  const batchUrl = `/batches/${encodeURIComponent(id)}`;
  usePageUsable(read.data !== undefined);
  // The editor's part that saves before the way back here.
  useEffect(() => reviewLeaving.whenQuiet(), []);

  if (read.data)
    return <Opened id={id} served={read.data} row={row} batchUrl={batchUrl} isNarrow={isNarrow} />;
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
