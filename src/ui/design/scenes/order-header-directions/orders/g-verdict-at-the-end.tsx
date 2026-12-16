import { VerdictHeader, OTHERS } from "../_headers";
import { Chain, OtherOrders } from "../_parts";

export const meta = { title: "G · Verdict at the end · other orders", viewport: "laptop", description: "The header on an early order, one with no Printify date, and one that has shipped." };

export default function Frame() {
  return (
    <OtherOrders
      orders={OTHERS}
      render={(order) => (
        <>
          <VerdictHeader order={order} />
          <Chain stages={order.stages} />
        </>
      )}
    />
  );
}
