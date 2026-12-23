import { DirectionB } from "../_B";

export const meta = {
  title: "B · Outbox · sending · v1",
  viewport: "mobile",
  description: "All three approved: On its way shows the computer sending them one at a time, with Undo on any it hasn't picked up.",
};

export default function Frame() {
  return <DirectionB state="sending" />;
}
