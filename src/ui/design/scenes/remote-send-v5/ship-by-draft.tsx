import { ShipBy } from "./_phone";

export const meta = {
  title: "Ship-by note in the timeline · v5",
  viewport: "mobile",
  description: "The ship-by note at the end of the timeline, with a read-only line saying which date it moves; Move date and send.",
};

export default function Frame() {
  return <ShipBy view="timeline" />;
}
