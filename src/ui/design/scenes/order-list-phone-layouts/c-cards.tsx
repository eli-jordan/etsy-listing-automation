import { PhoneList, CardRow } from "./_rows";

export const meta = {
  title: "C · Stage cards",
  viewport: "mobile",
  description: "Each order a card: the chain is its header with the current stage named, the body says who and what's next, the footer holds the status and a real Send button.",
};

export default function Frame() {
  return <PhoneList>{(row) => <CardRow row={row} />}</PhoneList>;
}
