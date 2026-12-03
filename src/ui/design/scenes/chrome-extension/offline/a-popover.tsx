import { slotsA } from "../_a";
import { Screen } from "../_page";

export const meta = {
  title: "A · Popover · not connected",
  viewport: "laptop",
  description: "Direction A (Popover). The app can't be reached: what to do, Try again and the URL setting.",
};

export default function Frame() {
  return <Screen state="offline" slots={slotsA("offline")} />;
}
