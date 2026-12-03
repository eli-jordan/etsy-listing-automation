import { slotsB } from "../_b";
import { Screen } from "../_page";

export const meta = {
  title: "B · Tray · extra revision, reply with price",
  viewport: "laptop",
  description: "Direction B (Tray). Lena's 4th change request, past the free revisions: a price reply to insert and the payment steps.",
};

export default function Frame() {
  return <Screen state="extra" slots={slotsB("extra")} />;
}
