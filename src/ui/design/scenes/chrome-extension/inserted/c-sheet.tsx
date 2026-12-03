import { slotsC } from "../_c";
import { Screen } from "../_page";

export const meta = {
  title: "C · Side sheet · inserted, waiting for Send",
  viewport: "laptop",
  description: "Direction C (Side sheet). Proof inserted into Etsy's reply box, waiting for the seller to press Send; Undo clears it.",
};

export default function Frame() {
  return <Screen state="inserted" slots={slotsC("inserted")} />;
}
