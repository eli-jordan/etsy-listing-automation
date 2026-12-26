import { at, REVIEWED } from "./_fixtures";
import { Sheet } from "./_Sheet";

export const meta = {
  title: "One listing · v16",
  viewport: "laptop",
  description: "Final. First image, title and lead read down the left; worn photos and every colour fill one wall; setup is one ticked line. Arrows step through the images.",
};

const START = { at: at("after-rain"), approved: REVIEWED };

export default function Frame() {
  return <Sheet start={START} />;
}
