import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { NOT_STARTED, startBatchDeploy } from "../batchDeploy/startBatchDeploy";
import { useBatchRun } from "../batchDeploy/useBatchRun";
import { sendOf } from "./reviewRules";
import type { End } from "./useEnd";
import { allAnswered } from "./useReview";

/** The last approval may have been in the button's corner. */
const APART_MS = 1_000;
const TOLD_MS = 4_000;
const DEPLOYING_POLL_MS = 5_000;

const FOLLOW: Parameters<typeof useBatchRun>[1] = {
  meta: { refresh: "page" },
  refetchInterval: ({ state }) => state.data?.finished === false && DEPLOYING_POLL_MS,
};

/** The way on to Etsy from the last screen: it plans the deploy *Deploy approved* does and opens its
 * page. No Enter reaches it, since Enter has approved one listing after another until now. */
export function useSend({ reviewing, isSettled }: End) {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const run = useBatchRun(id, FOLLOW);
  const sending = sendOf(reviewing.review.listings);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [told, setTold] = useState<{ how: string } | null>(null);
  useEffect(() => {
    if (!told) return;
    const timer = setTimeout(() => setTold(null), TOLD_MS);
    return () => clearTimeout(timer);
  }, [told]);
  const isHere = useRef(false);
  useEffect(() => {
    isHere.current = true;
    return () => {
      isHere.current = false;
    };
  }, []);

  const isMeant = () => isSettled(APART_MS);
  const can = sending.can && !starting && run === null;
  const tell = (how: string) => {
    if (can && isMeant()) setTold({ how });
  };
  async function start() {
    setStarting(true);
    setError(null);
    setTold(null);
    try {
      // One that is refused says so itself, and what goes is no longer what the seller saw.
      const isTaken = await allAnswered().then(
        () => true,
        () => false,
      );
      if (!isTaken) return;
      const url = await startBatchDeploy(id);
      if (isHere.current) void navigate(url);
    } catch {
      setError(NOT_STARTED);
    } finally {
      setStarting(false);
    }
  }
  return {
    ...sending,
    can,
    /** There is nothing to send, which its words say. */
    isEmpty: !sending.can,
    /** A deploy of the batch, which stands in the button's place. */
    run,
    error,
    told: told && `Enter doesn't send. ${told.how} when you're ready.`,
    /** A press in the button's place counts. */
    isMeant,
    start: () => void start(),
    /** Enter was pressed on the page. */
    onEnter: () => tell("Click the button"),
    /** For the button itself. */
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      if (!event.repeat) tell("Press Space");
    },
  };
}
