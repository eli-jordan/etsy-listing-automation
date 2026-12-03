import { slotsC } from "../_c";
import { Screen } from "../_page";

export const meta = {
  title: "C · Side sheet · toolbar popup",
  viewport: "laptop",
  description: "Direction C (Side sheet). The toolbar popup: connection, hourly check, Check now, Open app, App URL and build.",
};

export default function Frame() {
  return <Screen state="popup" slots={slotsC("popup")} />;
}
