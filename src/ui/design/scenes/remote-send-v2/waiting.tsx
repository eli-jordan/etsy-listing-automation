import { DirectionA } from "./_A";

export const meta = {
  title: "Computer offline · v2",
  viewport: "mobile",
  description: "The computer hasn't checked in: the bar turns amber and offers Copy & open in Etsy, or Cancel send.",
};

export default function Frame() {
  return <DirectionA state="waiting" />;
}
