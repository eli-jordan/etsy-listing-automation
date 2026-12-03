import { slotsC } from "../_c";
import { Screen } from "../_page";

export const meta = {
  title: "C · Side sheet · not connected",
  viewport: "laptop",
  description: "Direction C (Side sheet). The app can't be reached: what to do, Try again and the URL setting.",
};

export default function Frame() {
  return <Screen state="offline" slots={slotsC("offline")} />;
}
