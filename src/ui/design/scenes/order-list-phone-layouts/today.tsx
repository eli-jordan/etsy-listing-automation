import { PhoneList, TodayRow } from "./_rows";

export const meta = {
  title: "Before",
  viewport: "mobile",
  description: "The phone row before C was built, for comparison: number and kind, status, chain, buyer and item, next, ship by.",
};

export default function Frame() {
  return <PhoneList>{(row) => <TodayRow row={row} />}</PhoneList>;
}
