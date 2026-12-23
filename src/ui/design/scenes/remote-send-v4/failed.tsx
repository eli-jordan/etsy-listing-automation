import { Regular } from "./_phone";

export const meta = {
  title: "Send failed · v4",
  viewport: "mobile",
  description: "The send failed: a red border, and the line under it says nothing reached the buyer, with Try again.",
};

export default function Frame() {
  return <Regular state="failed" view="timeline" />;
}
