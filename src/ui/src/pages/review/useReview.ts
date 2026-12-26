import { type Mutation, useMutationState } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { answerSetup, approveRow, flagImage, reviewQuery, writeWords } from "../../api/batchReview";
import {
  type BatchDetail,
  batchQuery,
  type BatchReview,
  type ReviewListing,
  type ReviewSetupLine,
  type SetupChoice,
  type SetupPart,
} from "../../api/batches";
import { errorMessage } from "../../errors";
import { useClosingWarning } from "../../hooks/useUnsavedWarning";
import { queryClient, showAnswer } from "../../shell/query";
import { type Field, skip, type Skipped, withWords } from "./reviewRules";

const UNDO_MS = 8_000;

/** What a write makes of its listing. */
type Change = (listing: ReviewListing) => ReviewListing;

export type Deed = "approve" | "unapprove" | "flag" | "unflag" | "tag" | "untag" | SetupChoice;

interface Write {
  row: string;
  /** A refused title or lead stays in its field, and is no press to tell of. */
  deed: Deed | "words";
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
  /** What the deed was about, such as the tag. */
  of: string;
  why: string;
}

const approved =
  (reviewed: boolean): Change =>
  (listing) => ({
    ...listing,
    reviewed,
    // A new listing always has something to send. What Etsy has already, only the server compares.
    deployable: reviewed && (listing.deployable || !listing.on_etsy),
    flags: reviewed ? [] : listing.flags,
  });

const flagged =
  (image: string, on: boolean): Change =>
  (listing) => ({
    ...listing,
    reviewed: listing.reviewed && !on,
    deployable: listing.deployable && !on,
    flags: [
      ...listing.flags.filter((flag) => flag.image !== image),
      ...(on ? [{ image, changed: false }] : []),
    ],
  });

/** The batch page's answer has the row's approval, and leaves out that it took the flags off. */
const approvalIn =
  (row: string, { rows }: BatchDetail): Change =>
  (listing) => {
    const now = rows.find(({ id }) => id === row);
    if (!now) return listing;
    return { ...approved(now.reviewed)(listing), deployable: now.deployable };
  };

const withLine =
  (line: ReviewSetupLine): Change =>
  (listing) => ({
    ...listing,
    setup: listing.setup.map((each) => (each.part === line.part ? line : each)),
  });

const changeRow = (review: BatchReview, row: string, change: Change): BatchReview => ({
  ...review,
  listings: review.listings.map((listing) => (listing.row === row ? change(listing) : listing)),
});

const writesTo = (id: string) => ["review-write", id];

/** Those to a listing that the server hasn't answered, oldest first. */
const writesOut = (id: string, row: string) =>
  queryClient
    .getMutationCache()
    .findAll({ mutationKey: writesTo(id), status: "pending" })
    .filter((write) => (write.state.variables as Write).row === row);

const isDeed = (deeds: readonly Write["deed"][]) => (write: Mutation) =>
  deeds.includes((write.state.variables as Write).deed);

/** What changes the listing itself, which an approval goes by. */
const CHANGES: Deed[] = ["batch", "listing", "ask", "tag", "untag"];

/** The server names the field first, for a program to read. */
export const reasonOf = (failure: unknown) =>
  errorMessage(failure)
    .replace(/^etsy: (Value error, )?/, "")
    .replace(/^etsy\.title/, "The title");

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

const unanswered = new Set<Promise<void>>();

/** Once the server has answered every press so far. Rejects when it refused one. */
export const allAnswered = () => Promise.all(unanswered);

/** Writes to one listing go in the order pressed; those to different ones don't wait for each
 * other. */
function run(id: string, write: Write): Promise<void> {
  const answer = queryClient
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
  const forget = () => void unanswered.delete(answer);
  unanswered.add(answer);
  answer.then(forget, forget);
  return answer;
}

let lastVisit: { batch: string; skipped: Skipped } = { batch: "", skipped: {} };

/** What was skipped on this visit. It outlives the page, since *Edit* leads out of the review and
 * back, and goes when a review is opened `anew`. */
function skippedIn(batch: string, anew: boolean): Skipped {
  if (anew || lastVisit.batch !== batch) lastVisit = { batch, skipped: {} };
  return lastVisit.skipped;
}

/** The batch as the seller has it: what the server last said, seen through the presses it hasn't
 * answered. A refused one leaves nothing to put back. */
export function useReview(
  id: string,
  served: BatchReview,
  {
    keepsLast,
    anew,
  }: {
    /** The last approval can be taken back until `forgetLast`, and not for eight seconds. */
    keepsLast: boolean;
    /** It is opened from its beginning, and not at a listing. */
    anew: boolean;
  },
) {
  const waiting = useMutationState(
    {
      filters: { mutationKey: writesTo(id), status: "pending" },
      select: (write) => write.state.variables as Write,
    },
    queryClient,
  );
  // Closing or reloading the page drops what hasn't been sent, which behind slow pictures can be a while.
  useClosingWarning(waiting.length > 0);
  const review = useMemo(
    () => waiting.reduce((now, { row, expected }) => changeRow(now, row, expected), served),
    [served, waiting],
  );
  const [refusals, setRefusals] = useState<Refusal[]>([]);
  const [last, setLast] = useState<{ row: string } | null>(null);
  /** By row, the part answered last on a listing on screen. */
  const [answered, setAnswered] = useState<Readonly<Record<string, SetupPart | undefined>>>({});
  /** By row, the images whose flags were taken off on this visit. */
  const [unflagged, setUnflagged] = useState<Readonly<Record<string, string[]>>>({});
  /** By `<row> <part>`, what was there before the batch's was put on it on this visit. */
  const [had, setHad] = useState<Readonly<Record<string, ReviewSetupLine>>>({});
  const [skipped, setSkipped] = useState(() => skippedIn(id, anew));
  useEffect(() => {
    if (!last || keepsLast) return;
    const timer = setTimeout(() => setLast(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [last, keepsLast]);

  const write = useCallback(
    ({ row, name }: ReviewListing, deed: Deed, expected: Change, send: Write["send"], of = "") => {
      const forget = (all: Refusal[]) => all.filter((refusal) => refusal.row !== row);
      setRefusals(forget);
      run(id, { row, deed, expected, send }).catch((failure: unknown) => {
        // A later press on the listing has taken this one's place.
        if (!writesOut(id, row).every(isDeed(["words"]))) return;
        const why = reasonOf(failure);
        setRefusals((all) => [...forget(all), { row, name, deed, of, why }]);
      });
    },
    [id],
  );
  const approve = useCallback(
    (listing: ReviewListing, on: boolean) => {
      const { row } = listing;
      setLast(on ? { row } : null);
      const goesBy = on ? writesOut(id, row).filter(isDeed(CHANGES)) : [];
      write(listing, on ? "approve" : "unapprove", approved(on), async () => {
        // The seller approved the listing as it looked with that change on it.
        const refused = goesBy.find(({ state }) => state.status === "error");
        if (refused) throw refused.state.error;
        return approvalIn(row, await approveRow(id, row, on));
      });
    },
    [id, write],
  );
  const flag = useCallback(
    (listing: ReviewListing, image: string, on: boolean) => {
      const { row } = listing;
      setUnflagged((all) => {
        const others = (all[row] ?? []).filter((each) => each !== image);
        return { ...all, [row]: on ? others : [...others, image] };
      });
      write(listing, on ? "flag" : "unflag", flagged(image, on), async () => {
        const answer = await flagImage(id, row, image, on);
        return () => answer;
      });
    },
    [id, write],
  );
  const settle = useCallback(
    (listing: ReviewListing, line: ReviewSetupLine, choice: SetupChoice) => {
      const { row } = listing;
      const { part } = line;
      const key = `${row} ${part}`;
      const expected: Record<SetupChoice, ReviewSetupLine> = {
        batch: { ...line, ...served.setup[part], state: "same" },
        listing: { ...line, state: "kept" },
        ask: { ...(line.state === "same" ? (had[key] ?? line) : line), state: "open" },
      };
      if (choice === "batch") setHad((all) => ({ ...all, [key]: line }));
      setAnswered((all) => ({ ...all, [row]: choice === "ask" ? undefined : part }));
      write(listing, choice, withLine(expected[choice]), async () => {
        const answer = await answerSetup(id, row, part, choice);
        return () => answer;
      });
    },
    [id, write, served.setup, had],
  );
  const tag = useCallback(
    (listing: ReviewListing, tags: string[]) => {
      const added = tags.filter((each) => !listing.tags.includes(each));
      const taken = listing.tags.filter((each) => !tags.includes(each));
      const send = async () => {
        const answer = await writeWords(id, listing.row, { tags });
        return () => answer;
      };
      const of = (added.length > 0 ? added : taken).map((each) => `"${each}"`).join(", ");
      write(
        listing,
        added.length > 0 ? "tag" : "untag",
        (now) => withWords(now, { tags }),
        send,
        of,
      );
    },
    [id, write],
  );
  const saveWords = useCallback(
    ({ row }: ReviewListing, words: Partial<Record<Field, string>>) =>
      run(id, {
        row,
        deed: "words",
        expected: (listing) => withWords(listing, words),
        send: async () => {
          const answer = await writeWords(id, row, words);
          return () => answer;
        },
      }),
    [id],
  );
  const lineOf = (row: string, part: SetupPart) =>
    review.listings
      .find((listing) => listing.row === row)
      ?.setup.find((line) => line.part === part && line.state !== "open");
  return {
    review,
    approve,
    flag,
    /** Answers the question about a part, or has it asked again. */
    settle,
    /** Gives a listing these tags. */
    tag,
    /** Saves a title, a lead or both. Rejects when the server refuses them. */
    saveWords,
    skipped,
    /** Passes a listing over for this visit, for as long as its words aren't written. */
    skip: (listing: ReviewListing) => {
      lastVisit = { batch: id, skipped: skip(lastVisit.skipped, listing) };
      setSkipped(lastVisit.skipped);
    },
    /** Whether a part was settled by the seller, and so can be asked about again. */
    canAsk: ({ row }: ReviewListing, { part, state }: ReviewSetupLine) =>
      state === "kept" || (state === "same" && had[`${row} ${part}`] !== undefined),
    /** The part of a listing answered last, for as long as that listing is on screen. */
    answeredOn: ({ row }: ReviewListing) => {
      const part = answered[row];
      return part && lineOf(row, part);
    },
    /** The images of a listing whose flags were taken off on this visit. */
    unflaggedOn: ({ row }: ReviewListing): readonly string[] => unflagged[row] ?? [],
    /** Presses that failed, oldest first, one for a listing. */
    refusals,
    /** The seller has seen what failed on this listing, and goes on. */
    leave: useCallback(
      (row: string) => {
        setAnswered({});
        setRefusals((all) =>
          all.filter(
            (refusal) =>
              refusal.row !== row && served.listings.some((each) => each.row === refusal.row),
          ),
        );
      },
      [served],
    ),
    /** The listing approved last, while it still is: for eight seconds unless `keepsLast`. */
    last: review.listings.find((listing) => listing.row === last?.row && listing.reviewed),
    forgetLast: useCallback(() => setLast(null), []),
  };
}

export type Reviewing = ReturnType<typeof useReview>;
