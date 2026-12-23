import { DirectionA } from "./_A";

export const meta = {
  title: "Ship-by date · v2",
  viewport: "mobile",
  description: "A ship-by extension in the same sheet: the date choice sits between the conversation and the note, and the bar says Move date and send.",
};

export default function Frame() {
  return <DirectionA state="ship-by" />;
}
