import { DirectionB } from "../_B";

export const meta = {
  title: "B · Outbox · waiting · v1",
  viewport: "mobile",
  description: "The computer is offline: approved messages wait for it, and Undo takes one back to send by hand.",
};

export default function Frame() {
  return <DirectionB state="waiting" />;
}
