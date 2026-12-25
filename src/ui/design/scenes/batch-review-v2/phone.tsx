import { at, REVIEWED } from "./_fixtures";
import { PhoneReview } from "./_Phone";

export const meta = {
  title: "On a phone · v2",
  viewport: "mobile",
  description: "Round 2. The big picture across the top, the rest under it, Approve under the thumb.",
};

const START = { at: at("slow-mornings"), approved: [...REVIEWED, "after-rain"] };

export default function Frame() {
  return <PhoneReview start={START} />;
}
