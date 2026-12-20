import { BoardPreview } from "./_grid";

export const meta = {
  title: "C · Board preview, with bottom line",
  viewport: "mobile",
  description: "The same preview with the layout toggle on: every pin shows its one bottom line, so the seller can judge the strip version across the week.",
};

export default function Frame() {
  return <BoardPreview strip />;
}
