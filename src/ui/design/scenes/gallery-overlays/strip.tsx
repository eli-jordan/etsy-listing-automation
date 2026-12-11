import { ChipStrip } from "./_chips";

export const meta = {
  title: "Add with a chip, edit from the tile",
  viewport: "monitor",
  description: "An unselected chip adds the plain mockup with the newest proof; a selected chip opens its menu and shows a count past one image. Every mockup tile has one Edit button.",
};

export default function Frame() {
  return <ChipStrip />;
}
