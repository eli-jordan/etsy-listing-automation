import { at, LISTINGS } from "./_fixtures";
import { PhoneReview } from "./_Phone";

export const meta = {
  title: "On a phone, every listing looked at · v3",
  viewport: "mobile",
  description: "Round 3. The one left to fix on top, the nine approved under it.",
};

const START = {
  at: at("sourdough-era"),
  approved: LISTINGS.map((l) => l.id).filter((id) => id !== "plant-person"),
  flags: ["plant-person/photo-elevator-butter"],
  notes: { "plant-person": "Too big" },
  finished: true,
};

export default function Frame() {
  return <PhoneReview start={START} />;
}
