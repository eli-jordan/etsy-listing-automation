import { useMutationState } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  approveRow,
  type BatchDetail,
  batchQuery,
  type BatchReview,
  flagImage,
  type ReviewListing,
  reviewQuery,
} from "../../api/batches";
import { errorMessage } from "../../errors";
import { queryClient, showAnswer } from "../../shell/query";

const UNDO_MS = 8_000;

/** What a write makes of its listing. */
type Change = (listing: ReviewListing) => ReviewListing;

export type Deed = "approve" | "unapprove" | "flag" | "unflag";

interface Write {
  row: string;
  /** The listing is shown through this until the server has answered. */
  expected: Change;
  /** Gives what the answer makes of the listing. */
  send: () => Promise<Change>;
}

/** A press the server didn't take. */
export interface Refusal {
  row: string;
  /** The listing's. */
  name: string;
  deed: Deed;
  why: string;
}

const approved =
  (reviewed: boolean): Change =>
  (listing) => ({ ...listing, reviewed, flags: reviewed ? [] : listing.flags });

const flagged =
  (image: string, on: boolean): Change =>
  (listing) => ({
    ...listing,
    reviewed: listing.reviewed && !on,
    flags: [
      ...listing.flags.filter((flag) => flag.image !== image),
      ...(on ? [{ image, changed: false }] : []),
    ],
  });

/** The batch page's answer has the row's approval, and leaves out that it took the flags off. */
const answered =
  (row: string, { rows }: BatchDetail): Change =>
  (listing) => {
    const now = rows.find(({ id }) => id === row);
    if (!now) return listing;
    return { ...approved(now.reviewed)(listing), deployable: now.deployable };
  };

const changeRow = (review: BatchReview, row: string, change: Change): BatchReview => ({
  ...review,
  listings: review.listings.map((listing) => (listing.row === row ? change(listing) : listing)),
});

const writesTo = (id: string) => ["review-write", id];

/** Those the server hasn't answered, oldest first. */
const writesOut = (id: string) =>
  queryClient
    .getMutationCache()
    .findAll({ mutationKey: writesTo(id), status: "pending" })
    .map((write) => write.state.variables as Write);

async function send(id: string, { row, send }: Write): Promise<void> {
  const { queryKey } = reviewQuery(id);
  try {
    const change = await send();
    // `showAnswer` drops a read that is on its way, which may be older than this answer. What that
    // read would have brought of the other listings is asked for again.
    const dropped = queryClient.isFetching({ queryKey }) > 0;
    showAnswer<BatchReview | undefined>(queryKey, (now) => now && changeRow(now, row, change));
    if (dropped) void queryClient.invalidateQueries({ queryKey });
  } catch (failure) {
    // The page was out of date.
    void queryClient.invalidateQueries({ queryKey });
    throw failure;
  } finally {
    void queryClient.invalidateQueries(batchQuery(id));
  }
}

/** Writes to one listing go in the order pressed; those to different ones don't wait for each
 * other. */
const run = (id: string, write: Write): Promise<void> =>
  queryClient
    .getMutationCache()
    .build(queryClient, {
      mutationKey: writesTo(id),
      scope: { id: `${id} ${write.row}` },
      // Without a connection a press fails at once and can be made again, instead of waiting for
      // one unseen.
      networkMode: "always",
      mutationFn: () => send(id, write),
    })
    .execute(write);

/** The batch as the seller has it: what the server last said, seen through the presses it hasn't
 * answered. A refused one leaves nothing to put back. */
export function useReview(id: string, served: BatchReview) {
  const waiting = useMutationState(
    {
      filters: { mutationKey: writesTo(id), status: "pending" },
      select: (write) => write.state.variables as Write,
    },
    queryClient,
  );
  const review = useMemo(
    () => waiting.reduce((now, { row, expected }) => changeRow(now, row, expected), served),
    [served, waiting],
  );
  const [refusals, setRefusals] = useState<Refusal[]>([]);
  const [last, setLast] = useState<{ row: string } | null>(null);
  useEffect(() => {
    if (!last) return;
    const timer = setTimeout(() => setLast(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [last]);

  const write = useCallback(
    ({ row, name }: ReviewListing, deed: Deed, expected: Change, send: Write["send"]) => {
      const forget = (all: Refusal[]) => all.filter((refusal) => refusal.row !== row);
      setRefusals(forget);
      run(id, { row, expected, send }).catch((failure: unknown) => {
        // A later press on the listing has taken this one's place.
        if (writesOut(id).some((later) => later.row === row)) return;
        const why = errorMessage(failure);
        setRefusals((all) => [...forget(all), { row, name, deed, why }]);
      });
    },
    [id],
  );
  const approve = useCallback(
    (listing: ReviewListing, on: boolean) => {
      const { row } = listing;
      setLast(on ? { row } : null);
      write(listing, on ? "approve" : "unapprove", approved(on), async () =>
        answered(row, await approveRow(id, row, on)),
      );
    },
    [id, write],
  );
  const flag = useCallback(
    (listing: ReviewListing, image: string, on: boolean) =>
      write(listing, on ? "flag" : "unflag", flagged(image, on), async () => {
        const answer = await flagImage(id, listing.row, image, on);
        return () => answer;
      }),
    [id, write],
  );
  return {
    review,
    approve,
    flag,
    /** Presses that failed, oldest first, one for a listing. */
    refusals,
    /** The seller has seen what failed on this listing, and goes on. */
    leave: useCallback(
      (row: string) =>
        setRefusals((all) =>
          all.filter(
            (refusal) =>
              refusal.row !== row && served.listings.some((each) => each.row === refusal.row),
          ),
        ),
      [served],
    ),
    /** The listing approved within the last eight seconds, while it still is. */
    last: review.listings.find((listing) => listing.row === last?.row && listing.reviewed),
  };
}

export type Reviewing = ReturnType<typeof useReview>;
