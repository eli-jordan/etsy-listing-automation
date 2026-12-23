import { Custom } from "./_phone";

export const meta = {
  title: "Proof sent · v5",
  viewport: "mobile",
  description: "Proof 1 sent: the message with its picture, and Approved and Sent times under it.",
};

export default function Frame() {
  return <Custom state="sent" view="timeline" />;
}
