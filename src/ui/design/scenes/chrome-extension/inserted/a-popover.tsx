import { slotsA } from "../_a";
import { Screen } from "../_page";

export const meta = {
  title: "A · Popover · inserted, waiting for Send",
  viewport: "laptop",
  description: "Direction A (Popover). Proof inserted into Etsy's reply box, waiting for the seller to press Send; Undo clears it.",
};

export default function Frame() {
  return <Screen state="inserted" slots={slotsA("inserted")} />;
}
