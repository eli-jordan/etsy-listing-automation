import { at } from "./_fixtures";
import { Sheet } from "./_Sheet";

export const meta = {
  title: "An image to fix · v3",
  viewport: "laptop",
  description: "Round 3. The Butter image is flagged as too big: one tap for the reason, and the button sets the listing aside.",
};

const START = {
  at: at("plant-person"),
  approved: ["moth-and-moon", "one-more-chapter", "wildflower-society", "after-rain", "slow-mornings", "mushroom-foragers", "lake-days", "night-hike"],
  flags: ["plant-person/photo-elevator-butter"],
  notes: { "plant-person": "Too big" },
  look: "photo-elevator-butter",
};

export default function Frame() {
  return <Sheet start={START} />;
}
