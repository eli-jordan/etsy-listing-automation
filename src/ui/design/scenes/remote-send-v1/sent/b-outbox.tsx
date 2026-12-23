import { DirectionB } from "../_B";

export const meta = {
  title: "B · Outbox · sent · v1",
  viewport: "mobile",
  description: "Everything sent: the Outbox is empty and Sent today lists each message, read back from Etsy.",
};

export default function Frame() {
  return <DirectionB state="sent" />;
}
