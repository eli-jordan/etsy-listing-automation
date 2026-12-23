import { Custom } from "./_phone";

export const meta = {
  title: "Custom order · v6",
  viewport: "mobile",
  description: "A custom order: the proof on the buyer's shirt across the top, and the Next panel says proof 1 is ready in the timeline.",
};

export default function Frame() {
  return <Custom state="draft" view="top" />;
}
