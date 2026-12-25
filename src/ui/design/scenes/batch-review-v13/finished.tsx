import { at, LISTINGS } from "./_fixtures";
import { Sheet } from "./_Sheet";

export const meta = {
  title: "Every listing looked at · v13",
  viewport: "laptop",
  description: "Round 13. The review's own columns: what is flagged where the first image was, the nine approved on the wall, Send in the same corner.",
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
