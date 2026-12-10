import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { DesktopIcon } from "@phosphor-icons/react/dist/csr/Desktop";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { SmileyIcon } from "@phosphor-icons/react/dist/csr/Smiley";
import { SmileySadIcon } from "@phosphor-icons/react/dist/csr/SmileySad";
import { StarIcon } from "@phosphor-icons/react/dist/csr/Star";
import { dataOf } from "../../api/client";
import { prepareReviewRequest, readAs } from "../../api/followUps";
import type { OrderRow } from "../../api/orders";
import { copyText } from "../../clipboard";
import type { SwipeAction } from "../../phone/ListCard";
import { etsyAppUrl, sendHint } from "../followUps/send";
import { handedOverNote, printifyApproval, retryOrder } from "./nextPress";

/** Runs an action the card offers, then refreshes the list or says what went wrong. */
export type Run = (action: () => Promise<unknown>) => void;

/** What a swiped card's actions need from the list: run a request, open the order, or say
 * what just happened where the order page's Next card would. */
export type ListActs = { run: Run; open: () => void; notify: (text: string) => void };

function openAction(label: string, open: () => void): SwipeAction {
  return {
    label,
    short: "Open",
    icon: <ArrowRightIcon weight="bold" />,
    tone: "plain",
    onPress: open,
  };
}

/** The custom order's Next button on a phone, pressed from the list: retry, approve in
 * Printify, or an Etsy send handed over to the computer, exactly as the order page does. */
function nextAction(
  action: NonNullable<OrderRow["action"]>,
  row: OrderRow,
  { run, open, notify }: ListActs,
): SwipeAction[] {
  if (action.does === "wait") return [];
  if (action.does === "retry")
    return [
      {
        label: action.label,
        short: "Retry",
        icon: <ArrowsClockwiseIcon weight="bold" />,
        tone: "ok",
        onPress: () => run(() => dataOf(retryOrder(row.receipt))),
      },
    ];
  if (action.does === "printify") {
    const { href, newTab } = printifyApproval(action.url, row.receipt, true);
    return [
      {
        label: action.label,
        short: "Printify",
        icon: <ArrowSquareOutIcon weight="bold" />,
        tone: "link",
        href,
        newTab,
      },
    ];
  }
  if (action.does === "etsy")
    return [
      {
        label: "Send from your computer",
        short: "Send",
        icon: <DesktopIcon weight="bold" />,
        tone: "ok",
        onPress: () => notify(handedOverNote(action.label)),
      },
    ];
  // Tracking needs the parcels, which only the order page has; a shipped order is past its
  // custom phase anyway, so the list never offers it.
  return [openAction(action.label, open)];
}

/** The follow-up's Next on a phone: copy the due message and open the Etsy conversation, read
 * an unclear reply as happy or not, prepare a review request. */
function followUpActions(row: OrderRow, { run, notify }: ListActs): SwipeAction[] {
  const followUp = row.follow_up;
  if (followUp?.due && followUp.message) {
    const { message, conversation_id: conversation } = followUp;
    const name = row.buyer_first_name ?? `Order #${row.receipt}`;
    const copy = () =>
      void copyText(message).then((copied) =>
        notify(
          sendHint({ phone: true, opened: false, copied, name, linked: conversation !== null }),
        ),
      );
    return [
      {
        label: "Copy & open in Etsy",
        short: "Send",
        icon: <PaperPlaneTiltIcon weight="fill" />,
        tone: "ok",
        href: etsyAppUrl(conversation),
        onPress: copy,
      },
    ];
  }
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

/** An order card's swipe actions: its Next card's buttons, doing what they do on the order
 * page. Any other step that needs the seller opens the order; nothing to do, no swipe. */
export function orderActions(row: OrderRow, acts: ListActs): SwipeAction[] {
  const actions = row.action ? nextAction(row.action, row, acts) : followUpActions(row, acts);
  if (actions.length > 0 || row.group !== "needs_you") return actions;
  return [openAction(row.next, acts.open)];
}
