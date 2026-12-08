import { BTable } from "../desktop/b-icon-chain";
import { DesktopOrders } from "../_parts";

export const meta = {
  title: "Hover · list",
  viewport: "laptop",
  description: "B's list with one stage's hover card pinned open: Ana's Delivered stage - what it is, Done, and when.",
};

export default function Frame() {
  return <DesktopOrders table={(rows) => <BTable rows={rows} tip={{ receipt: 4271000004, at: 2 }} />} />;
}
