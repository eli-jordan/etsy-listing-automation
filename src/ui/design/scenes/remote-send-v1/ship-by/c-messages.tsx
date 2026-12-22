import { DirectionC } from "../_C";

export const meta = {
  title: "C · Messages · ship-by · v1",
  viewport: "mobile",
  description: "A ship-by extension from the composer: the date rides above the note, and the arrow moves the date and sends it.",
};

export default function Frame() {
  return <DirectionC state="ship-by" />;
}
