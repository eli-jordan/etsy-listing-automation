import { slotsB } from "../_b";
import { Screen } from "../_page";

export const meta = {
  title: "B · Tray · reply captured",
  viewport: "laptop",
  description: "Direction B (Tray). Marco's change request captured: how the app read it, the next step and the fix-it links.",
};

export default function Frame() {
  return <Screen state="reply" slots={slotsB("reply")} />;
}
