import { slotsC } from "../_c";
import { Screen } from "../_page";

export const meta = {
  title: "C · Side sheet · closed",
  viewport: "laptop",
  description: "Direction C (Side sheet). Reply box at rest: the tool shows the order's status before anything opens.",
};

export default function Frame() {
  return <Screen state="closed" slots={slotsC("closed")} />;
}
