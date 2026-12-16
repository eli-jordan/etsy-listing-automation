import { ListHeader, OTHERS } from "../_headers";
import { Chain, OtherOrders } from "../_parts";

export const meta = { title: "A · Like the list · other orders · v1", viewport: "laptop", description: "The header on an early order, one with no Printify date, and one that has shipped." };

export default function Frame() {
  return (
    <OtherOrders
      orders={OTHERS}
      render={(order) => (
        <>
          <ListHeader order={order} />
          <Chain stages={order.stages} />
        </>
      )}
    />
  );
}
