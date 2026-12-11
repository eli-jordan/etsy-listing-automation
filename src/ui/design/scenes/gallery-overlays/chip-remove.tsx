import { ChipStrip } from "./_chips";

export const meta = {
  title: "Remove one of two",
  viewport: "monitor",
  description: "Remove on a chip with two images (mustard ·2) lists them with a thumbnail and label; pick the one that goes.",
};

export default function Frame() {
  return <ChipStrip menu="mustard" removing justAdded={null} />;
}
