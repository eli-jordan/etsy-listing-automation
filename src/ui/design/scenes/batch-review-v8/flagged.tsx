import { at } from "./_fixtures";
import { Sheet } from "./_Sheet";

export const meta = {
  title: "An image to fix · v8",
  viewport: "laptop",
  description: "Round 8. The Butter image is flagged: Flagged, Edit and the reasons stand in its top corner, nothing moves, and the button says Next.",
};

const START = {
  at: at("plant-person"),
  approved: ["moth-and-moon", "one-more-chapter", "wildflower-society", "after-rain", "slow-mornings", "mushroom-foragers", "lake-days", "night-hike"],
  flags: ["plant-person/photo-elevator-butter"],
  notes: { "plant-person/photo-elevator-butter": ["Too low", "Too big"] },
  look: "photo-elevator-butter",
};

export default function Frame() {
  return <Sheet start={START} />;
}
