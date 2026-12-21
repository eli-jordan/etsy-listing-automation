// Etsy's sold-order page, where the test app's Send buttons land: the extension records which
// message to insert from the URL's fragment, and Message buyer opens the conversation.
import type { Overview } from "./api";
import { statusLabel } from "./format";
import { onLink } from "./navigation";

export function OrderPage({ receipt, overview }: { receipt: number; overview: Overview | null }) {
  const row = overview?.conversations.find((c) => c.receipt === receipt);
  const kind = /studio-assist=([a-z-]+)/.exec(location.hash)?.[1];
  const path = `/messages/${receipt}`;
  return (
    <div className="sim-etsy">
      <header className="sim-etsy__header">
        <span className="sim-etsy__title">Orders</span>
      </header>
      <main className="sim-orders">
        {kind && (
          <div className="sim-handoff" role="status">
            The Listings extension will offer the <strong>{kind.replaceAll("-", " ")}</strong> in
            this buyer's conversation. Open it with <em>Message buyer</em>.
          </div>
        )}
        <div className="sim-order-row">
          <span className="sim-avatar sim-avatar--lg" aria-hidden="true">
            {row?.buyer.charAt(0).toUpperCase() ?? "?"}
          </span>
          <div>
            <div className="sim-main__name">
              {row?.buyer ?? "Unknown buyer"} · #{receipt}
            </div>
            <div className="sim-muted">
              {row?.order ? statusLabel(row.order.status) : "Not taken in yet"}
            </div>
          </div>
          <a className="btn btn-primary sim-btn-sm" href={path} onClick={onLink(path)}>
            Message buyer
          </a>
        </div>
      </main>
    </div>
  );
}
