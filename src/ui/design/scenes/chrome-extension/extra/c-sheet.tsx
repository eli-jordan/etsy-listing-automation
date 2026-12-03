import { slotsC } from "../_c";
import { Screen } from "../_page";

export const meta = {
  title: "C · Side sheet · extra revision, reply with price",
  viewport: "laptop",
  description: "Direction C (Side sheet). Lena's 4th change request, past the free revisions: a price reply to insert and the payment steps.",
};

export default function Frame() {
  return <Screen state="extra" slots={slotsC("extra")} />;
}
