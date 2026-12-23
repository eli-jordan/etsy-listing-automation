import { DirectionB } from "../_B";

export const meta = {
  title: "B · Outbox · failed · v1",
  viewport: "mobile",
  description: "One send failed: it heads the Outbox under Didn't send with Retry, the others went out.",
};

export default function Frame() {
  return <DirectionB state="failed" />;
}
