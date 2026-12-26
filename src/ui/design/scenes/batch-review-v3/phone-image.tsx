import { at } from "./_fixtures";
import { PhoneReview } from "./_Phone";

export const meta = {
  title: "On a phone, one image · v3",
  viewport: "mobile",
  description: "Round 3. A tap opens an image across the whole screen; swipe for the next. This one is flagged as too big.",
};

const START = {
  at: at("plant-person"),
  approved: ["moth-and-moon", "one-more-chapter", "wildflower-society", "after-rain", "slow-mornings", "mushroom-foragers", "lake-days", "night-hike"],
  flags: ["plant-person/photo-elevator-butter"],
  notes: { "plant-person": "Too big" },
  look: "photo-elevator-butter",
  large: true,
};

export default function Frame() {
  return <PhoneReview start={START} />;
}
