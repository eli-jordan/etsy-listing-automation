import { at, LISTINGS } from "./_fixtures";
import { Review } from "./_Review";

export const meta = {
  title: "Every listing looked at · v2",
  viewport: "laptop",
  description: "Round 2. Nine approved and ready to deploy; the one set aside shows the image to fix.",
};

const START = {
  at: at("sourdough-era"),
  approved: LISTINGS.map((l) => l.id).filter((id) => id !== "plant-person"),
  flags: ["plant-person/photo-elevator-butter"],
  finished: true,
};

export default function Frame() {
  return <Review layout="queue" start={START} />;
}
