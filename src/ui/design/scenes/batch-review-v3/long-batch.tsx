import { LONG_BATCH } from "./_fixtures";
import { Sheet } from "./_Sheet";

export const meta = {
  title: "A batch of 25 · v3",
  viewport: "laptop",
  description: "Round 3. The strip along the top scrolls and keeps the current listing in the middle.",
};

const START = { at: 11, listings: LONG_BATCH, approved: LONG_BATCH.slice(0, 11).map((l) => l.id) };

export default function Frame() {
  return <Sheet start={START} />;
}
