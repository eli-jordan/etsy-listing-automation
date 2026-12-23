import { DirectionB } from "../_B";

export const meta = {
  title: "B · Outbox · entry · v1",
  viewport: "mobile",
  description: "The Outbox tab: every drafted message across orders under Ready for you, Review all, and what the computer sent today.",
};

export default function Frame() {
  return <DirectionB state="entry" />;
}
