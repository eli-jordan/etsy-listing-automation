import { Regular } from "./_phone";

export const meta = {
  title: "Approved · v3",
  viewport: "mobile",
  description: "Approved: the message's border turns dotted and a quiet line says when it was approved and that the computer hasn't sent it yet, with Cancel.",
};

export default function Frame() {
  return <Regular state="approved" view="timeline" />;
}
