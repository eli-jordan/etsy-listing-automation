import { LONG_BATCH } from "./_fixtures";
import { Sheet } from "./_Sheet";

export const meta = {
  title: "A batch of 25 · v15",
  viewport: "laptop",
  description: "Round 15. The strip keeps the current listing in the middle; the count opens the whole batch and the list of keys.",
};

const START = { at: 11, listings: LONG_BATCH, approved: LONG_BATCH.slice(0, 11).map((l) => l.id) };

export default function Frame() {
  return <Sheet start={START} />;
}
