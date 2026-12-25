import { at, REVIEWED } from "./_fixtures";
import { Sheet } from "./_Sheet";

export const meta = {
  title: "One listing · v3",
  viewport: "laptop",
  description: "Round 3. First image, title and lead read down the left; every other image on one wall; setup is one line.",
};

const START = { at: at("after-rain"), approved: REVIEWED };

export default function Frame() {
  return <Sheet start={START} />;
}
