import { BoardPreview } from "./_grid";

export const meta = {
  title: "C · Board preview",
  viewport: "mobile",
  description: "The pending week as a two-column Pinterest preview: every pin ticked by default, Saturday unticked, one Approve button for the ticked ones.",
};

export default function Frame() {
  return <BoardPreview />;
}
