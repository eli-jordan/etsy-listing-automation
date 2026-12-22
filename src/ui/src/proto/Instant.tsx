import { orderImageUrl } from "../api/orders";
import { ordersQuery } from "../api/queries";
import { OrderStatusTag } from "../pages/orders/OrderStatusTag";
import { StageChain } from "../pages/orders/StageChain";
import { GlassDetail } from "../phone/GlassDetail";
import { useIsPhone } from "../phone/usePhone";
import { BackLink } from "../components/ui/PageHead";
import { useData } from "../shell/query";

const Lines = ({ n }: { n: number }) => (
  <div className="px-skel" aria-hidden="true">
    {Array.from({ length: n }, (_, i) => (
      <i key={i} style={{ width: `${92 - ((i * 17) % 40)}%` }} />
    ))}
  </div>
);

/** An order drawn from its row in the list, while the rest of it loads. */
export function OrderAtOnce({ receipt }: { receipt: number }) {
  const phone = useIsPhone();
  const row = useData({ ...ordersQuery, enabled: false }).data?.orders.find(
    (r) => r.receipt === receipt,
  );
  if (!row) return <Lines n={6} />;
  const picture = row.photo && (
    <img
      className="size-full object-cover"
      style={{ viewTransitionName: "order-photo" }}
      src={orderImageUrl(receipt, row.photo, "thumbnail")}
      alt=""
    />
  );
  const body = (
    <>
      <BackLink crumb={{ label: "Orders", to: "/orders" }} pinned />
      <div className="flex items-center gap-2">
        <h1 className="page-head__title text-lg">#{receipt}</h1>
        <OrderStatusTag tone={row.tone} label={row.label} />
      </div>
      <StageChain stages={row.stages} waiting={false} size="page" />
      <h2 className="m-0">{row.next_step.title}</h2>
      <Lines n={5} />
    </>
  );
  return phone ? <GlassDetail hero={picture}>{body}</GlassDetail> : body;
}

/** A page's shape while its rows load. */
export const Rows = ({ n }: { n: number }) => (
  <div role="status" aria-label="Loading" className="px-rows">
    {Array.from({ length: n }, (_, i) => (
      <div key={i}>
        <i />
        <Lines n={2} />
      </div>
    ))}
  </div>
);
