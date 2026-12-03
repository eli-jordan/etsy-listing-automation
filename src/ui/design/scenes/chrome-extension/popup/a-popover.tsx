import { slotsA } from "../_a";
import { Screen } from "../_page";

export const meta = {
  title: "A · Popover · toolbar popup",
  viewport: "laptop",
  description: "Direction A (Popover). The toolbar popup: connection, hourly check, Check now, Open app, App URL and build.",
};

export default function Frame() {
  return <Screen state="popup" slots={slotsA("popup")} />;
}
