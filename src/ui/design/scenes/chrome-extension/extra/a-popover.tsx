import { slotsA } from "../_a";
import { Screen } from "../_page";

export const meta = {
  title: "A · Popover · extra revision, reply with price",
  viewport: "laptop",
  description: "Direction A (Popover). Lena's 4th change request, past the free revisions: a price reply to insert and the payment steps.",
};

export default function Frame() {
  return <Screen state="extra" slots={slotsA("extra")} />;
}
