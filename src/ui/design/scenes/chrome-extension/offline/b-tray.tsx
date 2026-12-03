import { slotsB } from "../_b";
import { Screen } from "../_page";

export const meta = {
  title: "B · Tray · not connected",
  viewport: "laptop",
  description: "Direction B (Tray). The app can't be reached: what to do, Try again and the URL setting.",
};

export default function Frame() {
  return <Screen state="offline" slots={slotsB("offline")} />;
}
