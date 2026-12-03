import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { Shell } from "./_Shell";
import { NEEDS_YOU, WAITING, orders, type Order } from "./_fixtures";
import { StateTag, orderFrame, rememberOrder } from "./_parts";

export const meta = {
  title: "Custom orders · v3",
  viewport: "laptop",
  description:
    "Every order on a custom listing, grouped by what it needs next: needs you, waiting, and done. Any row opens the order page.",
};

function Rows({ list }: { list: Order[] }) {
  return (
    <table className="listings co-table">
      <colgroup>
        <col style={{ width: "26%" }} />
        <col style={{ width: "19%" }} />
        <col style={{ width: "17%" }} />
        <col />
        <col style={{ width: "9%" }} />
      </colgroup>
      <thead>
        <tr>
          <th>Order</th>
          <th>Listing</th>
          <th>Status</th>
          <th>Next</th>
          <th>Ship by</th>
        </tr>
      </thead>
      <tbody>
        {list.map((o) => (
          <tr key={o.receipt} className="co-row" data-goto={orderFrame(o)} onClick={() => rememberOrder(o.receipt)}>
            <td>
              <span className="co-order-cell">
                <img className="co-thumb" src={o.photo} alt="" />
                <span>
                  <span className="co-order-cell__id co-num">#{o.receipt}</span>
                  <br />
                  <span className="co-muted co-small">
                    {o.buyer} · {o.placed}
                  </span>
                </span>
              </span>
            </td>
            <td>
              {o.listing}
              <br />
              <span className="co-muted co-small">{o.variant}</span>
            </td>
            <td>
              <StateTag state={o.state} />
            </td>
            <td className="co-small" style={{ maxWidth: 260 }}>
              {o.note}
            </td>
            <td className="co-num" style={{ whiteSpace: "nowrap" }}>
              {o.shipBy}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function Orders() {
  const needs = orders.filter((o) => NEEDS_YOU.includes(o.state));
  const waiting = orders.filter((o) => WAITING.includes(o.state));
  const done = orders.filter((o) => o.state === "shipped");
  return (
    <Shell>
      <div className="page-head">
        <h1 className="page-head__title">Custom orders</h1>
        <span className="page-head__meta">Synced with Etsy 14 minutes ago</span>
        <div className="page-head__actions">
          <button type="button" className="btn btn-ghost" title="Fetch new orders and replies from Etsy now (it also runs every hour)">
            <ArrowsClockwiseIcon aria-hidden="true" />
            Sync orders
          </button>
        </div>
      </div>

      <div className="toolbar">
        <input className="input toolbar__search" type="text" placeholder="Search by order, buyer or pet…" readOnly />
        <label className="toolbar__filter">
          <span className="toolbar__filter-label">Listing</span>
          <select className="input" defaultValue="all">
            <option value="all">All custom listings</option>
            <option>Western Pet Portrait Tee</option>
            <option>Metal Pet Tee</option>
          </select>
        </label>
      </div>

      <section className="co-group">
        <div className="co-group__head">
          <h2 className="co-group__title">Needs you</h2>
          <span className="co-muted co-num">{needs.length}</span>
        </div>
        <Rows list={needs} />
      </section>

      <section className="co-group">
        <div className="co-group__head">
          <h2 className="co-group__title">Waiting</h2>
          <span className="co-muted co-num">{waiting.length}</span>
        </div>
        <Rows list={waiting} />
      </section>

      <section className="co-group">
        <div className="co-group__head">
          <h2 className="co-group__title">Done</h2>
          <span className="co-muted co-num">{done.length} this week</span>
        </div>
        <Rows list={done} />
      </section>
    </Shell>
  );
}
