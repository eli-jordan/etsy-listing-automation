import { ShipBy } from "./_phone";

export const meta = {
  title: "Ship-by date · v4",
  viewport: "mobile",
  description: "The ship-by card the app already has: pick the new date, then Review the note scrolls to it.",
};

export default function Frame() {
  return <ShipBy view="top" />;
}
