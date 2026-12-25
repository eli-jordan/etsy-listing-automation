import { words } from "../../words";
import type { Deed, Refusal } from "./useReview";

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

/** What a press the server didn't take left as it was, and why: on the listing itself, or by its
 * name from elsewhere. */
export function refusalSays({ name, deed, of, why }: Refusal, isHere: boolean): string {
  const did = isHere ? HERE[deed] : `${words(name)} ${ELSEWHERE[deed]}`;
  const what = of ? `${did} ${of}.` : did;
  return `${what} ${why.replace(/[^.!?]$/, "$&.")}`;
}
