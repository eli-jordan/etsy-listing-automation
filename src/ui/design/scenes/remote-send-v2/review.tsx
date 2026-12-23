import { DirectionA } from "./_A";

export const meta = {
  title: "Review · v2",
  viewport: "mobile",
  description: "The frosted review sheet: the whole Etsy conversation, the draft dashed at its end, and a floating glass bar with the computer's status and Send from computer.",
};

export default function Frame() {
  return <DirectionA state="review" />;
}
