import type { ReviewListing } from "../../api/batches";
import { words } from "../../words";
import { answeredSays, besideOf, type Case } from "./reviewRules";
import type { Reviewing } from "./useReview";

interface Saying {
  says: string | null;
  /** What Undo takes back, where there is no room to say it. */
  what?: string;
  onUndo?: () => void;
}

/** What stands beside the main button, on either layout. */
export interface NoteProps {
  applies: Case;
  listing: ReviewListing;
  reviewing: Reviewing;
  /** The cursor is in the title or the lead: nothing else asks to be read. */
  isWriting: boolean;
  once: (act: () => void) => void;
  onGo: (row: string) => void;
  /** Goes on from a listing whose words have to be written first. */
  onSkip: () => void;
}

/** What holds this listing back, its last answer or the last approval, with what Undo takes back. */
export function noteOf(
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
  if (applies.is === "approved") return { says, what: "approval", onUndo: unapprove(listing) };
  if (applies.is === "words") return { says };
  // An image that didn't load says so in its own place too.
  if (says !== null && applies.is !== "unloaded") return { says };
  const answer = answeredOn(listing);
  if (answer && applies.is !== "asks")
    return {
      says: answeredSays(answer),
      what: answer.name,
      // Where a second press on the question lands.
      onUndo: () => once(() => settle(listing, answer, "ask")),
    };
  if (!last) return { says };
  const what = words(last.name);
  return { says: `${what} approved`, what, onUndo: unapprove(last) };
}
