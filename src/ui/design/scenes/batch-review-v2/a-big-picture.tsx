import { at, REVIEWED } from "./_fixtures";
import { Review } from "./_Review";

export const meta = {
  title: "A · Batch down the side, big picture · v2",
  viewport: "laptop",
  description: "Round 2. The batch runs down the left. Clicking an image puts it in the big picture beside the rest.",
};

const START = { at: at("after-rain"), approved: REVIEWED };

export default function Frame() {
  return <Review layout="queue" start={START} />;
}
