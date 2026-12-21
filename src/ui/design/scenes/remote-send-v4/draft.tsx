import { Regular } from "./_phone";

export const meta = {
  title: "Draft in the timeline · v4",
  viewport: "mobile",
  description: "The shipped note at the end of the order's timeline, dashed while it waits for you, with Send and Edit and the computer's status under it.",
};

export default function Frame() {
  return <Regular state="draft" view="timeline" />;
}
