import { DirectionA } from "../_A";

export const meta = {
  title: "A · On the order · sending · v1",
  viewport: "mobile",
  description: "Approved: the draft is in the conversation as approved, with progress until the computer picks it up and Cancel send while it hasn't.",
};

export default function Frame() {
  return <DirectionA state="sending" />;
}
