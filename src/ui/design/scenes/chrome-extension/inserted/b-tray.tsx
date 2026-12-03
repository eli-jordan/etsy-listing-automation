import { slotsB } from "../_b";
import { Screen } from "../_page";

export const meta = {
  title: "B · Tray · inserted, waiting for Send",
  viewport: "laptop",
  description: "Direction B (Tray). Proof inserted into Etsy's reply box, waiting for the seller to press Send; Undo clears it.",
};

export default function Frame() {
  return <Screen state="inserted" slots={slotsB("inserted")} />;
}
