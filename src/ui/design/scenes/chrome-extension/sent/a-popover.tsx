import { slotsA } from "../_a";
import { Screen } from "../_page";

export const meta = {
  title: "A · Popover · sent",
  viewport: "laptop",
  description: "Direction A (Popover). Just after Send: the proof is logged in the app and the order waits for the buyer.",
};

export default function Frame() {
  return <Screen state="sent" slots={slotsA("sent")} />;
}
