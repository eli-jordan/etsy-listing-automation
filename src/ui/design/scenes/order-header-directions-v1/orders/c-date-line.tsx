import { LineHeader, OTHERS } from "../_headers";
import { Chain, OtherOrders } from "../_parts";

export const meta = { title: "C · Date line · other orders · v1", viewport: "laptop", description: "The header on an early order, one with no Printify date, and one that has shipped." };

export default function Frame() {
  return (
    <OtherOrders
      orders={OTHERS}
      render={(order) => (
        <>
          <LineHeader order={order} />
          <Chain stages={order.stages} />
        </>
      )}
    />
  );
}
