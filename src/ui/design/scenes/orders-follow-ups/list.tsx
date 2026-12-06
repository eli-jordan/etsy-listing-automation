import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { DONE_TOTAL, ROWS } from "./_fixtures";
import { GroupHead, OrdersTable, Shell } from "./_parts";

export const meta = {
  title: "Orders",
  viewport: "laptop",
  description:
    "Every Etsy order on one page: custom orders with their proof steps, regular orders with their follow-up messages. A message due now sends from its row.",
};

export default function Frame() {
  const needs = ROWS.filter((r) => r.group === "needs_you");
  const waiting = ROWS.filter((r) => r.group === "waiting");
  const done = ROWS.filter((r) => r.group === "done");
  return (
    <Shell>
      <div className="page-head">
        <h1 className="page-head__title">Orders</h1>
        <span className="page-head__meta">Synced with Etsy 12 minutes ago</span>
        <div className="page-head__actions">
          <button type="button" className="btn btn-secondary">
            <ArrowsClockwiseIcon aria-hidden="true" />
            Sync orders
          </button>
        </div>
      </div>

      <div className="line-tabs" role="tablist" aria-label="Orders">
        <button type="button" role="tab" aria-selected className="line-tab">
          Orders <span className="co-nav-count fu-tab-count">{needs.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={false} className="line-tab" data-goto="orders-follow-ups/messages-tab">
          Follow-up messages
        </button>
      </div>

      <div className="toolbar">
        <input
          className="input toolbar__search"
          type="text"
          placeholder="Search by order, buyer, item or pet…"
          aria-label="Search orders"
        />
        <label className="toolbar__filter">
          <span className="toolbar__filter-label">Show</span>
          <select className="input ofu-toolbar-filter" defaultValue="all">
            <option value="all">All orders</option>
            <option value="custom">Custom orders</option>
            <option value="regular">Regular orders</option>
            <optgroup label="Custom listing">
              <option>Western Pet Portrait Tee</option>
              <option>Metal Pet Portrait Tee</option>
            </optgroup>
          </select>
        </label>
      </div>

      <section className="co-group" aria-label="Needs you">
        <GroupHead title="Needs you" count={needs.length} />
        <OrdersTable rows={needs} />
      </section>
      <section className="co-group" aria-label="Waiting">
        <GroupHead title="Waiting" count={waiting.length} hint="On you, the buyer, Printify or the parcel" />
        <OrdersTable rows={waiting} />
      </section>
      <section className="co-group" aria-label="Done">
        <GroupHead title="Done" count={DONE_TOTAL} />
        <OrdersTable rows={done} />
        <button type="button" className="btn btn-ghost ofu-done-more">
          <CaretDownIcon aria-hidden="true" />
          Show all {DONE_TOTAL} finished
        </button>
      </section>
    </Shell>
  );
}
