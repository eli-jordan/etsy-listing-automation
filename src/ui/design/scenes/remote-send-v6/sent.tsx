import { Regular } from "./_phone";

export const meta = {
  title: "Sent · v6",
  viewport: "mobile",
  description: "Sent: the message looks like any other you sent, with Approved and Sent times under it.",
};

export default function Frame() {
  return <Regular state="sent" view="timeline" />;
}
