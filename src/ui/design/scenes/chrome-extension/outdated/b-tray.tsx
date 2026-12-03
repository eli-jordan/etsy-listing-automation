import { slotsB } from "../_b";
import { Screen } from "../_page";

export const meta = {
  title: "B · Tray · updating to the app's build",
  viewport: "laptop",
  description: "Direction B (Tray). The extension is reloading to match the app's newer build.",
};

export default function Frame() {
  return <Screen state="outdated" slots={slotsB("outdated")} />;
}
