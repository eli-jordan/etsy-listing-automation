import { slotsA } from "../_a";
import { Screen } from "../_page";

export const meta = {
  title: "A · Popover · reply captured",
  viewport: "laptop",
  description: "Direction A (Popover). Marco's change request captured: how the app read it, the next step and the fix-it links.",
};

export default function Frame() {
  return <Screen state="reply" slots={slotsA("reply")} />;
}
