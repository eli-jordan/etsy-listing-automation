import { slotsC } from "../_c";
import { Screen } from "../_page";

export const meta = {
  title: "C · Side sheet · sent",
  viewport: "laptop",
  description: "Direction C (Side sheet). Just after Send: the proof is logged in the app and the order waits for the buyer.",
};

export default function Frame() {
  return <Screen state="sent" slots={slotsC("sent")} />;
}
