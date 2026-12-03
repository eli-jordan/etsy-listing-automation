import { slotsC } from "../_c";
import { Screen } from "../_page";

export const meta = {
  title: "C · Side sheet · proof ready",
  viewport: "laptop",
  description: "Direction C (Side sheet). Proof ready: the fly-out previews both images and the message, with Insert.",
};

export default function Frame() {
  return <Screen state="ready" slots={slotsC("ready")} />;
}
