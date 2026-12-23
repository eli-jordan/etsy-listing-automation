import { DirectionA } from "../_A";

export const meta = {
  title: "A · On the order · waiting · v1",
  viewport: "mobile",
  description: "The computer hasn't checked in: the message waits for it, with Copy & open in Etsy to send it by hand instead.",
};

export default function Frame() {
  return <DirectionA state="waiting" />;
}
