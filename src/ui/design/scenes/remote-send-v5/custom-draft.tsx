import { Custom } from "./_phone";

export const meta = {
  title: "Proof in the timeline · v5",
  viewport: "mobile",
  description: "Proof 1 at the end of the custom order's timeline, the mockup attached; the computer attaches the picture when it sends.",
};

export default function Frame() {
  return <Custom state="draft" view="timeline" />;
}
