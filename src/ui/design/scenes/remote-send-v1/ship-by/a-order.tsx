import { DirectionA } from "../_A";

export const meta = {
  title: "A · On the order · ship-by · v1",
  viewport: "mobile",
  description: "A ship-by extension in the same sheet: the date choice sits between the conversation and the note Etsy sends with it.",
};

export default function Frame() {
  return <DirectionA state="ship-by" />;
}
