import { slotsC } from "../_c";
import { Screen } from "../_page";

export const meta = {
  title: "C · Side sheet · updating to the app's build",
  viewport: "laptop",
  description: "Direction C (Side sheet). The extension is reloading to match the app's newer build.",
};

export default function Frame() {
  return <Screen state="outdated" slots={slotsC("outdated")} />;
}
