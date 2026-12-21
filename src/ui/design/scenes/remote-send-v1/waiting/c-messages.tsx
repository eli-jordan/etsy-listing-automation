import { DirectionC } from "../_C";

export const meta = {
  title: "C · Messages · waiting · v1",
  viewport: "mobile",
  description: "The computer is offline: a banner says so, and the queued message offers Cancel or Copy & open in Etsy.",
};

export default function Frame() {
  return <DirectionC state="waiting" />;
}
