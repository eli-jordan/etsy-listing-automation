import { at } from "./_fixtures";
import { Sheet } from "./_Sheet";

export const meta = {
  title: "An image to fix · v9",
  viewport: "laptop",
  description: "Round 9. The Butter image was just flagged: its reasons stand down the picture's edge, clear of the collar, and the button says Next.",
};

const START = {
  at: at("plant-person"),
  approved: ["moth-and-moon", "one-more-chapter", "wildflower-society", "after-rain", "slow-mornings", "mushroom-foragers", "lake-days", "night-hike"],
  flags: ["plant-person/photo-elevator-butter"],
  notes: { "plant-person/photo-elevator-butter": ["Too low", "Too big"] },
  look: "photo-elevator-butter",
  asked: true,
};

export default function Frame() {
  return <Sheet start={START} />;
}
