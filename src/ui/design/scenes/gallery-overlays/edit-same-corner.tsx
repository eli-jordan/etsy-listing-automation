import { START } from "./_edit";
import { polaroid, type Mockup } from "./_data";
import { EditDialog } from "./edit";

export const meta = {
  title: "Two Polaroids in one corner",
  viewport: "monitor",
  description: "Every corner stays available. Picking one another overlay already uses adds a quiet line under the corners; they overlap.",
};

// Luna's proof joins Bear's photo in the bottom right.
const start: Mockup = { ...START, overlays: [...START.overlays, polaroid({ kind: "sample-proof", sample: "s1", proof: "v1" }, "bottom-right", "or your cat")] };

export default function Frame() {
  return <EditDialog start={start} first={1} />;
}
