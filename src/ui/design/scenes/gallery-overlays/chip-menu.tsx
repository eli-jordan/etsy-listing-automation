import { ChipStrip } from "./_chips";

export const meta = {
  title: "Chip menu",
  viewport: "monitor",
  description: "Clicking a selected chip with one image (butter): add another butter image, or remove it straight away.",
};

export default function Frame() {
  return <ChipStrip menu="butter" justAdded={null} />;
}
