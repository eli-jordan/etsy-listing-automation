import { DirectionA } from "./_A";

export const meta = {
  title: "Send failed · v2",
  viewport: "mobile",
  description: "The send failed and nothing reached the buyer: the bar turns red with Try again, or Copy & open in Etsy.",
};

export default function Frame() {
  return <DirectionA state="failed" />;
}
