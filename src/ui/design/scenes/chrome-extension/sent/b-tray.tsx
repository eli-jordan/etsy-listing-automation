import { slotsB } from "../_b";
import { Screen } from "../_page";

export const meta = {
  title: "B · Tray · sent",
  viewport: "laptop",
  description: "Direction B (Tray). Just after Send: the proof is logged in the app and the order waits for the buyer.",
};

export default function Frame() {
  return <Screen state="sent" slots={slotsB("sent")} />;
}
