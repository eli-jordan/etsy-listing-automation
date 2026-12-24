import { useLayoutEffect, useRef } from "react";
import type { ReviewListing } from "../../api/batches";
import {
  type Button,
  buttonOf,
  type Case,
  caseOf,
  type Field,
  fieldOf,
  type Pictures,
} from "./reviewRules";
import { useLasting } from "./useLasting";

/** A press this soon after the page changed was meant for what was there before. */
const SETTLED_MS = 450;
const SLOW_MS = 300;

/** The one button: which row of the spec's table applies, what it says, and `press`, which Enter
 * and a click share. A press does nothing until the listing, the question about it or an *Approve* on
 * it has stood there for 450 ms, so nobody approves what they haven't seen. */
export function useMainButton({
  listing,
  pictures,
  more,
  covered,
  closed,
  saving,
  onApprove,
  onNext,
  onWrite,
}: {
  listing: ReviewListing;
  pictures: Pictures;
  /** Another listing waits. */
  more: boolean;
  /** Something is open over the page. */
  covered: boolean;
  /** Changes when a key closes a field: a second one was meant for the field as well. */
  closed: number;
  /** The seller has gone on and the words they wrote aren't saved yet. */
  saving: boolean;
  onApprove: () => void;
  onNext: () => void;
  /** Puts the cursor in what has to be written first. */
  onWrite: (field: Field) => void;
}): {
  applies: Case;
  button: Button | null;
  press: () => void;
  /** The same wait, for whatever else stands where the button does. */
  once: (act: () => void) => void;
} {
  const applies = caseOf(listing, pictures);
  const button = buttonOf(applies, more);
  const approves = button?.does === "approve";
  const slow = useLasting(applies.is === "loading", SLOW_MS);
  const slowSave = useLasting(saving, SLOW_MS);

  const since = useRef(0);
  const settle = () => {
    since.current = performance.now();
  };
  const asks = applies.is === "asks" ? applies.line.part : null;
  useLayoutEffect(settle, [listing.row, covered, asks, closed]);
  // Not when it turns from Approve to Next: F and then Enter is flag and go on.
  useLayoutEffect(() => {
    if (approves) settle();
  }, [approves]);

  const once = (act: () => void) => {
    if (performance.now() - since.current < SETTLED_MS) return;
    settle();
    act();
  };
  const says = (slowSave && "Saving") || (slow && "Loading images") || button?.words || "";
  const press = () => {
    if (saving || !button?.does) return;
    if (applies.is === "words") onWrite(fieldOf(applies.wrong));
    else once(button.does === "approve" ? onApprove : onNext);
  };
  return { applies, button: button && { ...button, words: says }, press, once };
}
