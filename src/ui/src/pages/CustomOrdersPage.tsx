import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { orderImageUrl, syncOrders, type OrderList, type OrderRow } from "../api/orders";
import { useNow } from "../hooks/useNow";
import { useIsPhone } from "../phone/usePhone";
import { OrderStatusTag } from "./orders/OrderStatusTag";
import { buyerName, isPhotoAnswer, monthDay, since } from "./orders/orderText";
import { announceOrdersChanged, useOrderList } from "./orders/useOrderList";
import { StatusChips } from "./phoneLists/StatusChips";
import "./orders/orders.css";

const GROUPS = [
  { key: "needs_you", title: "Needs you" },
  { key: "waiting", title: "Waiting" },
  { key: "done", title: "Done" },
] as const;

function matches(row: OrderRow, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === "") return true;
  const pets = Object.values(row.answers).filter((answer) => !isPhotoAnswer(answer));
  return [String(row.receipt), row.buyer_first_name ?? "", ...pets].some((text) =>
    text.toLowerCase().includes(needle),
  );
}

function OrderRows({ rows }: { rows: OrderRow[] }) {
  const navigate = useNavigate();
  const now = useNow();
  return (
    <table className="listings co-table">
      <colgroup>
        <col style={{ width: "26%" }} />
        <col style={{ width: "19%" }} />
        <col style={{ width: "17%" }} />
        <col />
        <col style={{ width: "72px" }} />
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
        {rows.map((row) => (
          <tr
            key={row.receipt}
            className="co-row"
            onClick={() => navigate(`/orders/${row.receipt}`)}
          >
            <td>
              <span className="co-order-cell">
                {row.photo ? (
                  <img
                    className="co-thumb"
                    src={orderImageUrl(row.receipt, row.photo, "thumbnail")}
                    alt=""
                  />
                ) : (
                  <span className="co-thumb" aria-hidden="true" />
                )}
                <span>
                  <Link
                    className="co-order-cell__id co-num"
                    to={`/orders/${row.receipt}`}
                    onClick={(event) => event.stopPropagation()}
                  >
                    #{row.receipt}
                  </Link>
                  <br />
                  <span className="co-muted co-small">
                    {`${buyerName(row.buyer_first_name)} · ${since(row.ordered_at, now)}`}
                  </span>
                </span>
              </span>
            </td>
            <td>
              {row.listing}
              <br />
              <span className="co-muted co-small">{`${row.variant.colour} · ${row.variant.size}`}</span>
            </td>
            <td>
              <OrderStatusTag status={row.status} label={row.label} />
            </td>
            <td className="co-small">{row.next}</td>
            <td className="co-num co-nowrap">{row.ship_by ? monthDay(row.ship_by) : ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type Group = OrderRow["group"];

const GROUP_LABELS = Object.fromEntries(GROUPS.map(({ key, title }) => [key, title])) as Record<
  Group,
  string
>;

/** The phone's list (interactions, *Phone*): one stacked row per order under the status chips,
 * on what needs you until the seller picks another chip. */
function PhoneOrders({ rows }: { rows: OrderRow[] }) {
  const navigate = useNavigate();
  const [picked, setPicked] = useState<"all" | Group | null>(null);
  const filter = picked ?? (rows.some((row) => row.group === "needs_you") ? "needs_you" : "all");
  const shown = rows.filter((row) => filter === "all" || row.group === filter);
  return (
    <>
      <div className="co-phone-filters">
        <StatusChips
          statuses={rows.map((row) => row.group)}
          labels={GROUP_LABELS}
          value={filter}
          onChange={setPicked}
        />
      </div>
      <ul
        className="m-list co-list"
        aria-label={`${filter === "all" ? "All" : GROUP_LABELS[filter]} orders`}
      >
        {shown.map((row) => (
          <li key={row.receipt} className="m-row">
            <button
              type="button"
              className="m-row__main"
              onClick={() => navigate(`/orders/${row.receipt}`)}
            >
              {row.photo ? (
                <img
                  className="co-thumb"
                  src={orderImageUrl(row.receipt, row.photo, "thumbnail")}
                  alt=""
                />
              ) : (
                <span className="co-thumb" aria-hidden="true" />
              )}
              <span className="co-list__text">
                <span className="co-list__id co-num">#{row.receipt}</span>
                <OrderStatusTag status={row.status} label={row.label} />
                <span className="co-list__sub">{`${row.listing} · ${row.variant.colour} · ${row.variant.size}`}</span>
                <span className="co-list__next">{row.next}</span>
              </span>
              {row.ship_by && (
                <span className="co-list__ship co-num">
                  <span className="co-muted">Ship by</span>
                  <strong>{monthDay(row.ship_by)}</strong>
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function SyncButton({ onSynced }: { onSynced: (list: OrderList) => void }) {
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");

  function sync() {
    setSyncing(true);
    setError("");
    syncOrders()
      .then((list) => {
        onSynced(list);
        announceOrdersChanged(); // the nav's count of orders that need the seller too
      })
      .catch((failure: unknown) =>
        setError(failure instanceof Error ? failure.message : "The orders were not synced."),
      )
      .finally(() => setSyncing(false));
  }

  return (
    <>
      <button
        type="button"
        className="btn btn-ghost"
        title="Fetch new orders and replies from Etsy now (it also runs every hour)"
        disabled={syncing}
        onClick={sync}
      >
        <ArrowsClockwiseIcon aria-hidden="true" />
        {syncing ? "Syncing…" : "Sync orders"}
      </button>
      {error && (
        <p className="app__status co-sync-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

export function CustomOrdersPage() {
  const { list, setList, error } = useOrderList();
  const [query, setQuery] = useState("");
  // The Listings page's orders link opens the page on its listing.
  const named = useSearchParams()[0].get("listing") ?? "";
  const [listing, setListing] = useState(named);
  const now = useNow();
  const phone = useIsPhone();
  const orders = useMemo(() => list?.orders ?? [], [list]);
  const listings = useMemo(() => [...new Set(orders.map((row) => row.listing))].sort(), [orders]);
  const shown = orders.filter(
    (row) => matches(row, query) && (listing === "" || row.listing === listing),
  );

  return (
    <>
      <div className="page-head">
        <h1 className="page-head__title">Custom orders</h1>
        {list && (
          <span className="page-head__meta">
            {list.synced_at
              ? `Synced with Etsy ${since(list.synced_at, now)}`
              : "Not synced with Etsy yet"}
          </span>
        )}
        <div className="page-head__actions">
          <SyncButton onSynced={setList} />
        </div>
      </div>

      {error && (
        <p className="app__status" role="alert">
          {error}
        </p>
      )}
      {list?.extension_alert && (
        <p className="app__status co-sync-error" role="alert">
          {list.extension_alert}
        </p>
      )}

      {list && orders.length === 0 && (
        <div className="bc-empty">
          <p className="bc-empty__title">No custom orders yet</p>
          <p className="co-muted co-small">
            Orders on custom listings appear here when Etsy reports them, every hour or when you
            sync.
          </p>
        </div>
      )}

      {orders.length > 0 && (
        <>
          <div className="toolbar">
            <input
              className="input toolbar__search"
              type="text"
              placeholder="Search by order, buyer or pet…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {phone ? (
              listing !== "" && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label={`${listing}: show every listing`}
                  onClick={() => setListing("")}
                >
                  {listing} ✕
                </button>
              )
            ) : (
              <label className="toolbar__filter">
                <span className="toolbar__filter-label">Listing</span>
                <select
                  className="input"
                  value={listing}
                  onChange={(event) => setListing(event.target.value)}
                >
                  <option value="">All custom listings</option>
                  {listings.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {phone && <PhoneOrders rows={shown} />}
          {!phone &&
            GROUPS.map(({ key, title }) => {
              const rows = shown.filter((row) => row.group === key);
              if (rows.length === 0) return null;
              return (
                <section key={key} className="co-group" aria-label={title}>
                  <div className="co-group__head">
                    <h2 className="co-group__title">{title}</h2>
                    <span className="co-muted co-num">{rows.length}</span>
                  </div>
                  <OrderRows rows={rows} />
                </section>
              );
            })}
          {shown.length === 0 && <p className="text-muted">No orders match.</p>}
        </>
      )}
    </>
  );
}
