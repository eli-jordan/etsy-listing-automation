import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useMatch } from "react-router-dom";
import { reviewQuery } from "../../api/batchReview";
import type { BatchReview, ReviewImage, ReviewListing } from "../../api/batches";
import { Alert } from "../../components/ui/Alert";
import type { LeavingPage } from "../../hooks/leavingPage";
import type { UseAutosave } from "../../hooks/useAutosave";
import { useHeldLeaving } from "../../hooks/useHeldLeaving";
import { useIsPhone } from "../../phone/usePhone";
import { showAnswer } from "../../shell/query";
import type { ListingDetail } from "../../types";
import { withWords } from "../review/reviewRules";
import { type ReviewPlace, reviewUrl } from "./wayBack";

/** A listing of the review as the editor saved it, as far as its words and pictures go: the review
 * reads the rest again, and what it has until then never shows those from before. */
function edited(
  before: ReviewListing,
  { name, etsy, media, picture_versions: versions }: ListingDetail,
): ReviewListing {
  const isChanged = (id: string) =>
    JSON.stringify(versions[id]) !== JSON.stringify(before.picture_versions[id]);
  const words = { title: etsy.title, lead: etsy.description.lead, tags: etsy.tags };
  return {
    ...withWords(before, words),
    name,
    picture_versions: versions,
    images: before.images.flatMap((image) => {
      if (typeof image.entry === "string") return image;
      const entry = media.find((each) => typeof each === "object" && each.id === image.id);
      return entry ? { ...image, entry: entry as ReviewImage["entry"] } : [];
    }),
    flags: before.flags.map((flag) => ({
      ...flag,
      changed: flag.changed || isChanged(flag.image),
    })),
  };
}

/** Puts what the editor saved into the answer the review shows until it has read a new one. */
function handOver(batch: string, row: string, detail: ListingDetail) {
  showAnswer<BatchReview | undefined>(
    reviewQuery(batch).queryKey,
    (review) =>
      review && {
        ...review,
        listings: review.listings.map((listing) =>
          listing.row === row ? edited(listing, detail) : listing,
        ),
      },
  );
}

function HeldUntilSaved({ page }: { page: LeavingPage }) {
  useHeldLeaving(page.holds, page.leave);
  return null;
}

/** Why the page stayed, wherever the seller has scrolled to. A phone's listing says it in its own
 * head, which only its image page covers. */
function Refused({ children }: { children: string }) {
  const covers = useMatch("/listings/:name/images/:key") !== null;
  if (useIsPhone() && !covers) return null;
  return createPortal(
    <Alert
      tone="danger"
      className="fixed bottom-[calc(12px+env(safe-area-inset-bottom,0px))] left-1/2 z-66 max-w-[560px] [transform:translateX(-50%)] phone:inset-x-[12px] phone:max-w-none phone:[transform:none]"
    >
      {children}
    </Alert>,
    document.body,
  );
}

/** For an editor that a review opened: every way back there, the browser's Back too, saves first
 * and stays when that fails. */
export function ReviewLeaving({
  place: { batch, row },
  autosave: { flush, snapshot, save, galleryConflict },
  onPage,
}: {
  place: ReviewPlace;
  autosave: Pick<UseAutosave, "flush" | "snapshot" | "save" | "galleryConflict">;
  /** Given what an editor on the page has to ask for it. */
  onPage: (page: LeavingPage | null) => void;
}) {
  const [others, setOthers] = useState(0);
  const [refused, setRefused] = useState("");
  const page = useMemo<LeavingPage>(() => {
    const url = reviewUrl(batch);
    return {
      // What replaces an address follows a save, or a listing that was deleted.
      holds: ({ nextLocation, historyAction }) =>
        historyAction !== "REPLACE" && nextLocation.pathname.startsWith(url),
      leave: async () => {
        const settled = await flush();
        setRefused(settled.written ? "" : settled.message);
        if (settled.written) handOver(batch, row, snapshot().detail);
        return settled.written;
      },
      takeOver: () => {
        setOthers((count) => count + 1);
        return () => setOthers((count) => count - 1);
      },
    };
  }, [batch, row, flush, snapshot]);
  useEffect(() => {
    onPage(page);
    return () => onPage(null);
  }, [onPage, page]);
  const isSaved = save.kind === "saved" && galleryConflict === null;
  return (
    <>
      {others === 0 && <HeldUntilSaved page={page} />}
      {refused && !isSaved && <Refused>{`Not saved — ${refused}`}</Refused>}
    </>
  );
}
