import { DirectionC } from "../_C";

export const meta = {
  title: "C · Messages · review · v1",
  viewport: "mobile",
  description: "The conversation, chat-app style: the due message waits in the composer, filled and editable; the arrow is the approval.",
};

export default function Frame() {
  return <DirectionC state="review" />;
}
