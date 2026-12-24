import { at, LISTINGS } from "./_fixtures";
import { Sheet } from "./_Sheet";

export const meta = {
  title: "Every listing looked at · v3",
  viewport: "laptop",
  description: "Round 3. The one listing left to fix comes first; sending the other nine is the quiet choice until it is done.",
};

const START = {
  at: at("sourdough-era"),
  approved: LISTINGS.map((l) => l.id).filter((id) => id !== "plant-person"),
  flags: ["plant-person/photo-elevator-butter"],
  notes: { "plant-person": "Too big" },
  finished: true,
};

export default function Frame() {
  return <Sheet start={START} />;
}
