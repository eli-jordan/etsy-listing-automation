import { slotsA } from "../_a";
import { Screen } from "../_page";

export const meta = {
  title: "A · Popover · updating to the app's build",
  viewport: "laptop",
  description: "Direction A (Popover). The extension is reloading to match the app's newer build.",
};

export default function Frame() {
  return <Screen state="outdated" slots={slotsA("outdated")} />;
}
