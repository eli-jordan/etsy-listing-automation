import { JourneyChain, OTHERS, Title } from "../_headers";
import { OtherOrders } from "../_parts";

export const meta = { title: "D · Buyer to recipient · other orders · v1", viewport: "laptop", description: "The header on an early order, one with no Printify date, and one that has shipped." };

export default function Frame() {
  return (
    <OtherOrders
      orders={OTHERS}
      render={(order) => (
        <>
          <Title order={order} />
          <JourneyChain order={order} />
        </>
      )}
    />
  );
}
