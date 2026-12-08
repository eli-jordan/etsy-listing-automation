import { PhoneList, TidyRow } from "./_rows";

export const meta = {
  title: "A · Tidy stack",
  viewport: "mobile",
  description: "Three aligned lines: buyer and item with ship-by, the status, the chain. Order number, variant and the Next sentence move to the order page; custom/regular becomes a badge on the picture.",
};

export default function Frame() {
  return <PhoneList>{(row) => <TidyRow row={row} />}</PhoneList>;
}
