import { DirectionB } from "../_B";

export const meta = {
  title: "B · Outbox · review · v1",
  viewport: "mobile",
  description: "Reviewing one of three: the whole Etsy conversation above, the reply pinned below with Edit, then Skip or Approve, which moves to the next.",
};

export default function Frame() {
  return <DirectionB state="review" />;
}
