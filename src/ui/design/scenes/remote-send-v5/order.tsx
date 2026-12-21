import { Regular } from "./_phone";

export const meta = {
  title: "Order page · v5",
  viewport: "mobile",
  description: "A regular order's phone page: the Next panel says the shipped note is ready, and Review the note scrolls down to it in the timeline.",
};

export default function Frame() {
  return <Regular state="draft" view="top" />;
}
