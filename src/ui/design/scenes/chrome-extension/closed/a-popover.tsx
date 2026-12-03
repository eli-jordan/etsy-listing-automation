import { slotsA } from "../_a";
import { Screen } from "../_page";

export const meta = {
  title: "A · Popover · closed",
  viewport: "laptop",
  description: "Direction A (Popover). Reply box at rest: the tool shows the order's status before anything opens.",
};

export default function Frame() {
  return <Screen state="closed" slots={slotsA("closed")} />;
}
