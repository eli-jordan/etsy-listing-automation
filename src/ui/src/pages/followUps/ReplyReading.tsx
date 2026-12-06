import type { Reading } from "../../api/followUps";
import { READING_LABEL } from "./followUpText";

/** The custom order's chip colours: happy reads like an approval, unhappy like changes. */
const CHIP: Record<Reading, string> = {
  happy: "approval",
  unhappy: "changes",
  question: "question",
  unclear: "note",
};

/** How a reply to the check-in reads, and what that did: a happy one asks for a review, any
 * other closes the order. */
export function ReplyReading({ reading }: { reading: Reading }) {
  return (
    <div className="ox-tl__class">
      <span className={`ox-chip ox-chip--${CHIP[reading]}`}>{READING_LABEL[reading]}</span>
      <span className="ox-tl__action">
        → {reading === "happy" ? "Ask for a review" : "Order closed, no review request"}
      </span>
    </div>
  );
}
