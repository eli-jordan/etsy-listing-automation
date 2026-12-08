import { PhoneList, RingRow } from "./_rows";

export const meta = {
  title: "B · Progress ring",
  viewport: "mobile",
  description: "The chain becomes a segmented ring around the picture. Two lines: status in its colour, then buyer and item, with a small step line. A message due now is a send icon at the edge.",
};

export default function Frame() {
  return <PhoneList>{(row) => <RingRow row={row} />}</PhoneList>;
}
