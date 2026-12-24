import { at, LISTINGS } from "./_fixtures";
import { Sheet } from "./_Sheet";

export const meta = {
  title: "Every listing looked at · v8",
  viewport: "laptop",
  description: "Round 8. The flagged image on the left with Edit and Remove flag; the nine approved on the right; Send in the usual corner.",
};

const START = {
  at: at("sourdough-era"),
  approved: LISTINGS.map((l) => l.id).filter((id) => id !== "plant-person"),
  flags: ["plant-person/photo-elevator-butter"],
  notes: { "plant-person/photo-elevator-butter": ["Too low", "Too big"] },
  finished: true,
};

export default function Frame() {
  return <Sheet start={START} />;
}
