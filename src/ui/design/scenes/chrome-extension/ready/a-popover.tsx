import { slotsA } from "../_a";
import { Screen } from "../_page";

export const meta = {
  title: "A · Popover · proof ready",
  viewport: "laptop",
  description: "Direction A (Popover). Proof ready: the fly-out previews both images and the message, with Insert.",
};

export default function Frame() {
  return <Screen state="ready" slots={slotsA("ready")} />;
}
