import { at } from "./_fixtures";
import { Sheet } from "./_Sheet";

export const meta = {
  title: "An image to fix · v11",
  viewport: "laptop",
  description: "Round 11. The Butter image was just flagged: its reasons stand in a small card beside the picture, clear of the shirt, and the button says Next.",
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
