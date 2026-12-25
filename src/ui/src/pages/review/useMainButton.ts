import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReviewListing } from "../../api/batches";
import { type Button, buttonOf, type Case, caseOf, type Pictures } from "./reviewRules";

/** A press this soon after the page changed was meant for what was there before. */
const SETTLED_MS = 450;
const SLOW_MS = 300;

/** Whether `on` has been so for a while. */
function useLasting(on: boolean, ms: number): boolean {
  const [lasted, setLasted] = useState(false);
  if (!on && lasted) setLasted(false);
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => setLasted(true), ms);
    return () => clearTimeout(timer);
  }, [on, ms]);
  return on && lasted;
}

/** The one button: which row of the spec's table applies, what it says, and `press`, which Enter
 * and a click share. A press does nothing until the listing, the question about it or an *Approve* on
 * it has stood there for 450 ms, so nobody approves what they haven't seen. */
export function useMainButton({
  listing,
  pictures,
  more,
  covered,
  onApprove,
  onNext,
}: {
  listing: ReviewListing;
  pictures: Pictures;
  /** Another listing waits. */
  more: boolean;
  /** Something is open over the page. */
  covered: boolean;
  onApprove: () => void;
  onNext: () => void;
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

  const since = useRef(0);
  const settle = () => {
    since.current = performance.now();
  };
  const asks = applies.is === "asks" ? applies.line.part : null;
  useLayoutEffect(settle, [listing.row, covered, asks]);
  // Not when it turns from Approve to Next: F and then Enter is flag and go on.
  useLayoutEffect(() => {
    if (approves) settle();
  }, [approves]);

  const once = (act: () => void) => {
    if (performance.now() - since.current < SETTLED_MS) return;
    settle();
    act();
  };
  return {
    applies,
    button: button && slow ? { ...button, words: "Loading images" } : button,
    press: () => {
      if (button?.does) once(button.does === "approve" ? onApprove : onNext);
    },
    once,
  };
}
