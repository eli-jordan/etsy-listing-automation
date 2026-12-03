import { slotsB } from "../_b";
import { Screen } from "../_page";

export const meta = {
  title: "B · Tray · toolbar popup",
  viewport: "laptop",
  description: "Direction B (Tray). The toolbar popup: connection, hourly check, Check now, Open app, App URL and build.",
};

export default function Frame() {
  return <Screen state="popup" slots={slotsB("popup")} />;
}
