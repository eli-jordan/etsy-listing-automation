import { slotsC } from "../_c";
import { Screen } from "../_page";

export const meta = {
  title: "C · Side sheet · reply captured",
  viewport: "laptop",
  description: "Direction C (Side sheet). Marco's change request captured: how the app read it, the next step and the fix-it links.",
};

export default function Frame() {
  return <Screen state="reply" slots={slotsC("reply")} />;
}
