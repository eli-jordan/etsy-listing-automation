import { slotsB } from "../_b";
import { Screen } from "../_page";

export const meta = {
  title: "B · Tray · proof ready",
  viewport: "laptop",
  description: "Direction B (Tray). Proof ready: the fly-out previews both images and the message, with Insert.",
};

export default function Frame() {
  return <Screen state="ready" slots={slotsB("ready")} />;
}
