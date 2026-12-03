import { slotsB } from "../_b";
import { Screen } from "../_page";

export const meta = {
  title: "B · Tray · closed",
  viewport: "laptop",
  description: "Direction B (Tray). Reply box at rest: the tool shows the order's status before anything opens.",
};

export default function Frame() {
  return <Screen state="closed" slots={slotsB("closed")} />;
}
