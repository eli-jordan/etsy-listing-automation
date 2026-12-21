import { DirectionA } from "../_A";

export const meta = {
  title: "A · On the order · failed · v1",
  viewport: "mobile",
  description: "The send failed and nothing reached the buyer: Try again, or Copy & open in Etsy.",
};

export default function Frame() {
  return <DirectionA state="failed" />;
}
