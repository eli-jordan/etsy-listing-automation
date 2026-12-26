import { at } from "./_fixtures";
import { Sheet } from "./_Sheet";

export const meta = {
  title: "An image to fix · v16",
  viewport: "laptop",
  description: "Final. The seller's choice: a flag is one press on, one press off, and asks for no reason. The listing is held back and the button says Next.",
};

const START = {
  at: at("plant-person"),
  approved: ["moth-and-moon", "one-more-chapter", "wildflower-society", "after-rain", "slow-mornings", "mushroom-foragers", "lake-days", "night-hike"],
  flags: ["plant-person/photo-elevator-butter"],
  look: "photo-elevator-butter",
};

export default function Frame() {
  return <Sheet start={START} />;
}
