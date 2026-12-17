import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { SmileyIcon } from "@phosphor-icons/react/dist/csr/Smiley";
import { SmileySadIcon } from "@phosphor-icons/react/dist/csr/SmileySad";
import { StarIcon } from "@phosphor-icons/react/dist/csr/Star";
import { prepareReviewRequest, readAs } from "../../api/followUps";
import type { NextAction, OrderRow } from "../../api/orders";
import { copyText } from "../../clipboard";
import type { SwipeAction } from "../../phone/ListCard";
import { etsyHandOff } from "./etsyHandOff";
import { printifyOrderLink, retryOrder } from "./nextPress";
import { writeReceipt } from "./useOrderPage";

/** Runs a write the card offers (`writeReceipt`), and says what went wrong. */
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

/** The custom order's Next button on a phone, pressed from the list: retry or approve in
 * Printify exactly as the order page does; anything else opens the order. */
function nextAction(action: NextAction, row: OrderRow, { run, open }: ListActs): SwipeAction[] {
  if (action.does === "wait") return [];
  if (action.does === "retry")
    return [
      {
        label: action.label,
        short: "Retry",
        icon: <ArrowsClockwiseIcon weight="bold" />,
        tone: "ok",
        onPress: () => run(() => writeReceipt(row.receipt, () => retryOrder(row.receipt))),
      },
    ];
  if (action.does === "printify") {
    const { href, newTab } = printifyOrderLink(action.url, row.receipt, true);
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
  // A proof, reminder or answer goes out only after the seller has looked at the order, which
  // the list doesn't show; tracking needs the parcels, which only the order page has (and a
  // shipped order is past its custom phase anyway). Both open the order.
  return [openAction(action.label, open)];
}

/** The follow-up's Next on a phone: copy the due message and open the Etsy conversation, read
 * an unclear reply as happy or not, prepare a review request. */
function followUpActions(row: OrderRow, { run, notify }: ListActs): SwipeAction[] {
  const kind = row.next_step.kind;
  const followUp = row.follow_up;
  if (kind === "due_message" && followUp?.due) {
    // The swipe is the phone's list: it copies the words and opens Etsy's app.
    const handOff = etsyHandOff(
      {
        part: "follow_up",
        receipt: row.receipt,
        message: followUp.due,
        words: row.next_step.body,
        name: row.buyer_first_name ?? `Order #${row.receipt}`,
      },
      { phone: true, conversation: followUp.conversation_id },
    );
    const copy = () =>
      void copyText(handOff.copies ?? "").then((copied) => notify(handOff.after(copied)));
    return [
      {
        label: handOff.label,
        short: "Send",
        icon: <PaperPlaneTiltIcon weight="fill" />,
        tone: "ok",
        ...(handOff.url && { href: handOff.url }),
        onPress: copy,
      },
    ];
  }
  if (kind === "reply")
    return [
      {
        label: "They're happy",
        short: "Happy",
        icon: <SmileyIcon weight="bold" />,
        tone: "ok",
        onPress: () => run(() => writeReceipt(row.receipt, () => readAs(row.receipt, "happy"))),
      },
      {
        label: "Not happy",
        icon: <SmileySadIcon weight="bold" />,
        tone: "bad",
        onPress: () => run(() => writeReceipt(row.receipt, () => readAs(row.receipt, "unhappy"))),
      },
    ];
  if (kind === "review_request")
    return [
      {
        label: "Prepare review request",
        short: "Review",
        icon: <StarIcon weight="bold" />,
        tone: "ok",
        onPress: () =>
          run(() => writeReceipt(row.receipt, () => prepareReviewRequest(row.receipt))),
      },
    ];
  return [];
}

function ownActions(row: OrderRow, acts: ListActs): SwipeAction[] {
  const { kind, primary } = row.next_step;
  if (kind !== "custom" && kind !== "printify_approval") return followUpActions(row, acts);
  return primary ? nextAction(primary, row, acts) : [];
}

/** An order card's swipe actions: its Next step's buttons, doing what they do on the order
 * page. Any other step that needs the seller opens the order; nothing to do, no swipe. */
export function orderActions(row: OrderRow, acts: ListActs): SwipeAction[] {
  const actions = ownActions(row, acts);
  if (actions.length > 0 || row.group !== "needs_you") return actions;
  return [openAction(row.next || row.label, acts.open)];
}
