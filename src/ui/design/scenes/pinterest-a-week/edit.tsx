import { EditPage } from "./_edit";

export const meta = {
  title: "A · One pin",
  viewport: "mobile",
  description: "Monday's pin on its own page: photo-only preview, facts, new image, edit text, move day, and the four title/description versions.",
};

export default function Frame() {
  return <EditPage strip={false} />;
}
