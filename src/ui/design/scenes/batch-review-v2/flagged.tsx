import { at, REVIEWED } from "./_fixtures";
import { Review } from "./_Review";

export const meta = {
  title: "An image to fix · v2",
  viewport: "laptop",
  description: "Round 2. The Butter image is flagged: the main button sets the listing aside instead of approving it.",
};

const START = {
  at: at("plant-person"),
  approved: [...REVIEWED, "after-rain", "slow-mornings", "mushroom-foragers", "lake-days", "night-hike"],
  flags: ["plant-person/photo-elevator-butter"],
  look: 5,
};

export default function Frame() {
  return <Review layout="queue" start={START} />;
}
