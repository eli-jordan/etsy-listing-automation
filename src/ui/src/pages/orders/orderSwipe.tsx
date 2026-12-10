import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { SmileyIcon } from "@phosphor-icons/react/dist/csr/Smiley";
import { SmileySadIcon } from "@phosphor-icons/react/dist/csr/SmileySad";
import { StarIcon } from "@phosphor-icons/react/dist/csr/Star";
import { client, dataOf } from "../../api/client";
import { prepareReviewRequest, readAs } from "../../api/followUps";
import { orderPath, type OrderRow } from "../../api/orders";
import type { SwipeAction } from "../../phone/ListCard";
import { PRINTIFY_ORDERS_URL } from "./links";

/** Runs an action the card offers, then refreshes the list or says what went wrong. */
export type Run = (action: () => Promise<unknown>) => void;

function openAction(label: string, open: () => void): SwipeAction {
  return {
    label,
    short: "Open",
    icon: <ArrowRightIcon weight="bold" />,
    tone: "plain",
    onPress: open,
  };
}

/** The custom part's Next button, where the list can press it: retry a failed design run,
 * approve in Printify. A step done on the order page (send, pick a proof, track) opens it. */
function nextAction(
  action: NonNullable<OrderRow["action"]>,
  row: OrderRow,
  run: Run,
  open: () => void,
) {
  if (action.does === "wait") return [];
  if (action.does === "retry") {
    const retry = () => dataOf(client.POST("/api/orders/{receipt}/retry", orderPath(row.receipt)));
    return [
      {
        label: action.label,
        short: "Retry",
        icon: <ArrowsClockwiseIcon weight="bold" />,
        tone: "ok" as const,
        onPress: () => run(retry),
      },
    ];
  }
  if (action.does === "printify")
    return [
      {
        label: action.label,
        short: "Printify",
        icon: <ArrowSquareOutIcon weight="bold" />,
        tone: "link" as const,
        href: action.url ?? PRINTIFY_ORDERS_URL,
      },
    ];
  return [openAction(action.label, open)];
}

/** The follow-up's Next: send a message due (on the order page), read an unclear reply as
 * happy or not, prepare a review request. */
function followUpActions(row: OrderRow, run: Run, open: () => void): SwipeAction[] {
  const followUp = row.follow_up;
  if (followUp?.due)
    return [
      {
        label: "Send the message",
        short: "Send",
        icon: <PaperPlaneTiltIcon weight="fill" />,
        tone: "ok",
        onPress: open,
      },
    ];
  if (followUp?.reply_action)
    return [
      {
        label: "They're happy",
        short: "Happy",
        icon: <SmileyIcon weight="bold" />,
        tone: "ok",
        onPress: () => run(() => readAs(row.receipt, "happy")),
      },
      {
        label: "Not happy",
        icon: <SmileySadIcon weight="bold" />,
        tone: "bad",
        onPress: () => run(() => readAs(row.receipt, "unhappy")),
      },
    ];
  if (followUp?.can_prepare_review_request)
    return [
      {
        label: "Prepare review request",
        short: "Review",
        icon: <StarIcon weight="bold" />,
        tone: "ok",
        onPress: () => run(() => prepareReviewRequest(row.receipt)),
      },
    ];
  return [];
}

/** An order card's swipe actions: what its Next step offers. Any other step that needs the
 * seller opens the order; nothing to do, no swipe. */
export function orderActions(row: OrderRow, run: Run, open: () => void): SwipeAction[] {
  const actions = row.action
    ? nextAction(row.action, row, run, open)
    : followUpActions(row, run, open);
  if (actions.length > 0 || row.group !== "needs_you") return actions;
  return [openAction(row.next, open)];
}
