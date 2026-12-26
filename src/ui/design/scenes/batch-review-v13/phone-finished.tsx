import { at, LISTINGS } from "./_fixtures";
import { PhoneReview } from "./_Phone";

export const meta = {
  title: "On a phone, every listing looked at · v13",
  viewport: "mobile",
  description: "Round 13. The flagged one on top with Edit and Remove flag, the nine approved under it, Send under the thumb.",
};

const START = {
  at: at("sourdough-era"),
  approved: LISTINGS.map((l) => l.id).filter((id) => id !== "plant-person"),
  flags: ["plant-person/photo-elevator-butter"],
  notes: { "plant-person/photo-elevator-butter": ["Too low", "Too big"] },
  finished: true,
};

export default function Frame() {
  return <PhoneReview start={START} />;
}
