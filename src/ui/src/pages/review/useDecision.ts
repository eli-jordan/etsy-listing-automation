import { useContext } from "react";
import { useNavigate } from "react-router-dom";
import type { ReviewListing } from "../../api/batches";
import { OVER_REVIEW } from "../editor/wayBack";
import type { useEditorLinks } from "./editorUrls";
import { Board, usePicturesOn } from "./pictureBoard";
import { type Answer, type Field, nextWaiting } from "./reviewRules";
import { useMainButton } from "./useMainButton";
import type { Reviewing } from "./useReview";
import type { Wording } from "./useWords";

/** What is pressed to decide on a listing, whichever layout it is on: the main button, or the
 * answers to the question that stands in its place, and where the review goes after. */
export function useDecision({
  at,
  listing,
  reviewing,
  editor,
  wording,
  covered,
  instead = "",
  onWrite,
  onGo,
}: {
  at: number;
  listing: ReviewListing;
  reviewing: Reviewing;
  editor: ReturnType<typeof useEditorLinks>;
  wording: Wording;
  covered: boolean;
  /** Another button in the main one's place, by a text of its own. */
  instead?: string;
  onWrite: (field: Field) => void;
  onGo: (row: string, act?: () => void) => void;
}) {
  const navigate = useNavigate();
  const next = nextWaiting(reviewing.review.listings, at, reviewing.skipped);
  const goOn = (act?: () => void) => onGo(next?.row ?? "end", act);
  const main = useMainButton({
    listing: wording.listing ?? listing,
    pictures: usePicturesOn(useContext(Board)),
    more: next !== undefined,
    covered,
    instead,
    closed: wording.closed,
    saving: wording.leavingTo !== null,
    onApprove: () => goOn(() => reviewing.approve(listing, true)),
    onNext: goOn,
    onWrite,
  });
  const line = main.applies.is === "asks" ? main.applies.line : null;
  return {
    ...main,
    /** The part of the setup that is asked about. */
    line,
    answer: ({ does }: Answer) => {
      if (!line) return;
      main.once(() => {
        if (does === "editor") {
          editor.remember();
          void navigate(editor.full, { state: OVER_REVIEW });
        } else reviewing.settle(listing, line, does);
      });
    },
    /** Goes on from a listing whose words have to be written first. */
    skip: () => main.once(() => goOn(() => reviewing.skip(listing))),
  };
}
