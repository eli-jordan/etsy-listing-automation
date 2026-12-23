import { DirectionC } from "../_C";

export const meta = {
  title: "C · Messages · failed · v1",
  viewport: "mobile",
  description: "The send failed: the message is marked not sent, with Try again or Copy & open in Etsy.",
};

export default function Frame() {
  return <DirectionC state="failed" />;
}
