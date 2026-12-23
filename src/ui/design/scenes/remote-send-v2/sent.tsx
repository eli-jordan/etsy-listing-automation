import { DirectionA } from "./_A";

export const meta = {
  title: "Sent · v2",
  viewport: "mobile",
  description: "Back on the order: a glass toast says the computer sent it and the app read it back, and the Next panel has moved on to delivery.",
};

export default function Frame() {
  return <DirectionA state="sent" />;
}
