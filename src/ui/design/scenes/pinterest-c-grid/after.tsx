import { BoardPreview } from "./_grid";

export const meta = {
  title: "C · After approval",
  viewport: "mobile",
  description: "Thursday of the approved week in the same preview: posted, failed (outlined, tap to retry) and scheduled pins, Saturday an empty slot.",
};

export default function Frame() {
  return <BoardPreview after />;
}
