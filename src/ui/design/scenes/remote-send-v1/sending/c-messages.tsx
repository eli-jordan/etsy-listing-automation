import { DirectionC } from "../_C";

export const meta = {
  title: "C · Messages · sending · v1",
  viewport: "mobile",
  description: "Sent from the composer: the message sits in the thread with a clock until the computer picks it up, and a toast offers Undo.",
};

export default function Frame() {
  return <DirectionC state="sending" />;
}
