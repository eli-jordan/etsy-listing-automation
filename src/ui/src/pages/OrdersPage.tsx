import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { orderImageUrl, type OrderRow } from "../api/orders";
import { useNow } from "../hooks/useNow";
import { useIsPhone } from "../phone/usePhone";
import { MessagesTab } from "./followUps/MessagesTab";
import { openOnEtsy } from "./followUps/send";
import { OrderStatusTag } from "./orders/OrderStatusTag";
import { buyerName, isPhotoAnswer, monthDay, since } from "./orders/orderText";
import { ItemPicture } from "./orders/RegularOrder";
import { IntakeAlert, SyncButton } from "./orders/SyncOrders";
import { useOrderList } from "./orders/useOrderList";
import { StatusChips } from "./phoneLists/StatusChips";
import "./followUps/followUps.css";
import "./orders/orders.css";

const GROUPS = [
  { key: "needs_you", title: "Needs you", hint: "" },
  { key: "waiting", title: "Waiting", hint: "On the buyer, Printify or the parcel" },
  { key: "done", title: "Done", hint: "" },
] as const;

/** Done shows the latest few until the seller asks for the rest, or searches. */
const DONE_SHOWN = 8;

type Show = "all" | "custom" | "regular" | `listing:${string}`;

function matches(row: OrderRow, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === "") return true;
  const answers = Object.values(row.answers ?? {}).filter((answer) => !isPhotoAnswer(answer));
  return [String(row.receipt), row.buyer_first_name ?? "", row.listing, ...answers].some((text) =>
    text.toLowerCase().includes(needle),
  );
}

function shown(row: OrderRow, show: Show): boolean {
  if (show === "all") return true;
  if (show === "custom") return row.custom;
  if (show === "regular") return !row.custom;
  return row.custom && row.listing === show.slice("listing:".length);
}

function showLabel(show: Show): string {
  if (show.startsWith("listing:")) return show.slice("listing:".length);
  return show === "custom" ? "Custom orders" : "Regular orders";
}

function Thumb({ row }: { row: OrderRow }) {
  if (row.photo)
    return (
      <img className="co-thumb" src={orderImageUrl(row.receipt, row.photo, "thumbnail")} alt="" />
    );
  if (!row.custom) return <ItemPicture listing={row.design} className="co-thumb fu-thumb" />;
  return <span className="co-thumb" aria-hidden="true" />;
}

/** The row's **Send**: opens the order on Etsy with the due message handed to Studio assist,
 * without opening the order here. */
function SendCell({ row }: { row: OrderRow }) {
  const [opened, setOpened] = useState(false);
  const due = row.follow_up?.due;
  return (
    <span className="fu-next-cell">
      <span className="fu-next-cell__text">{row.next}</span>
      {due && (
        <button
          type="button"
          className="btn btn-primary btn-sm fu-send"
          title="Open the order on Etsy with this message filled in"
          aria-label={`Send ${buyerName(row.buyer_first_name)} the message`}
          onClick={(event) => {
            event.stopPropagation();
            openOnEtsy(row.receipt, due);
            setOpened(true);
          }}
        >
          {opened ? <CheckIcon aria-hidden="true" /> : <PaperPlaneTiltIcon aria-hidden="true" />}
          {opened ? "Opened" : "Send"}
        </button>
      )}
    </span>
  );
}

function OrderRows({ rows }: { rows: OrderRow[] }) {
  const navigate = useNavigate();
  const now = useNow();
  return (
    <table className="listings co-table">
      <colgroup>
        <col style={{ width: "24%" }} />
        <col style={{ width: "22%" }} />
        <col style={{ width: "16%" }} />
        <col />
        <col style={{ width: "72px" }} />
      </colgroup>
      <thead>
        <tr>
          <th>Order</th>
          <th>Item</th>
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
                <Thumb row={row} />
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
              <span className="co-muted co-small">
                {row.variant}
                {row.custom && <span className="tag tag-neutral fu-custom">Custom</span>}
              </span>
            </td>
            <td>
              <OrderStatusTag tone={row.tone} label={row.label} />
            </td>
            <td className="co-small">
              <SendCell row={row} />
            </td>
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
 * on what needs you until the seller picks another chip. A row opens its order, where a due
 * message is copied and opened in the Sell on Etsy app. */
function PhoneOrders({ rows }: { rows: OrderRow[] }) {
  const navigate = useNavigate();
  const [picked, setPicked] = useState<"all" | Group | null>(null);
  const filter = picked ?? (rows.some((row) => row.group === "needs_you") ? "needs_you" : "all");
  const listed = rows.filter((row) => filter === "all" || row.group === filter);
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
        {listed.map((row) => (
          <li key={row.receipt} className="m-row">
            <button
              type="button"
              className="m-row__main"
              onClick={() => navigate(`/orders/${row.receipt}`)}
            >
              <Thumb row={row} />
              <span className="co-list__text">
                <span className="co-list__id co-num">#{row.receipt}</span>
                <OrderStatusTag tone={row.tone} label={row.label} />
                <span className="co-list__sub">
                  {[buyerName(row.buyer_first_name), row.listing, row.variant]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <span className="co-list__next">
                  {row.follow_up?.due && <PaperPlaneTiltIcon aria-hidden="true" />} {row.next}
                </span>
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

function DesktopGroups({ rows, searching }: { rows: OrderRow[]; searching: boolean }) {
  const [allDone, setAllDone] = useState(false);
  return (
    <>
      {GROUPS.map(({ key, title, hint }) => {
        const inGroup = rows.filter((row) => row.group === key);
        if (inGroup.length === 0) return null;
        const folded = key === "done" && !allDone && !searching && inGroup.length > DONE_SHOWN;
        return (
          <section key={key} className="co-group" aria-label={title}>
            <div className="co-group__head">
              <h2 className="co-group__title">{title}</h2>
              <span className="co-muted co-num">{inGroup.length}</span>
              {hint && <span className="co-muted co-small fu-group__hint">{hint}</span>}
            </div>
            <OrderRows rows={folded ? inGroup.slice(0, DONE_SHOWN) : inGroup} />
            {folded && (
              <button
                type="button"
                className="btn btn-ghost fu-more"
                onClick={() => setAllDone(true)}
              >
                <CaretDownIcon aria-hidden="true" />
                Show all {inGroup.length} finished
              </button>
            )}
          </section>
        );
      })}
    </>
  );
}

function OrdersTab({ orderList }: { orderList: ReturnType<typeof useOrderList> }) {
  const { list, setList, error } = orderList;
  const [query, setQuery] = useState("");
  // The Listings page's orders link opens the page on its custom listing.
  const named = useSearchParams()[0].get("listing");
  const [show, setShow] = useState<Show>(named ? `listing:${named}` : "all");
  const phone = useIsPhone();
  const orders = useMemo(() => list?.orders ?? [], [list]);
  const listings = useMemo(
    () => [...new Set(orders.filter((row) => row.custom).map((row) => row.listing))].sort(),
    [orders],
  );
  const rows = orders.filter((row) => matches(row, query) && shown(row, show));

  return (
    <>
      {error && (
        <p className="app__status" role="alert">
          {error}
        </p>
      )}
      <IntakeAlert list={list} onSynced={setList} />
      {list?.sync_error && (
        <p className="app__status co-sync-error" role="alert">
          The last sync couldn't finish everything: {list.sync_error}
        </p>
      )}
      {list?.extension_alert && (
        <p className="app__status co-sync-error" role="alert">
          {list.extension_alert}
        </p>
      )}

      {list && orders.length === 0 && (
        <div className="bc-empty">
          <p className="bc-empty__title">No orders yet</p>
          <p className="co-muted co-small">
            Etsy orders appear here once they're paid, every hour or when you sync. Each one gets a
            note when it ships, a check-in once it arrives, and a review request if the buyer is
            happy.
          </p>
        </div>
      )}

      {orders.length > 0 && (
        <>
          <div className="toolbar">
            <input
              className="input toolbar__search"
              type="text"
              placeholder="Search by order, buyer, item or pet…"
              aria-label="Search orders"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {phone ? (
              show !== "all" && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label={`${showLabel(show)}: show every order`}
                  onClick={() => setShow("all")}
                >
                  {showLabel(show)} ✕
                </button>
              )
            ) : (
              <label className="toolbar__filter">
                <span className="toolbar__filter-label">Show</span>
                <select
                  className="input fu-show"
                  value={show}
                  onChange={(event) => setShow(event.target.value as Show)}
                >
                  <option value="all">All orders</option>
                  <option value="custom">Custom orders</option>
                  <option value="regular">Regular orders</option>
                  {listings.length > 0 && (
                    <optgroup label="Custom listing">
                      {listings.map((name) => (
                        <option key={name} value={`listing:${name}`}>
                          {name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </label>
            )}
          </div>
          {phone ? (
            <PhoneOrders rows={rows} />
          ) : (
            <DesktopGroups rows={rows} searching={query.trim() !== "" || show !== "all"} />
          )}
          {rows.length === 0 && <p className="text-muted">No orders match.</p>}
        </>
      )}
    </>
  );
}

export function OrdersPage() {
  const orderList = useOrderList();
  const { list, setList } = orderList;
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "messages" ? "messages" : "orders";
  const now = useNow();
  const pick = (next: typeof tab) =>
    setParams(next === "orders" ? {} : { tab: next }, { replace: true });

  return (
    <>
      <div className="page-head">
        <h1 className="page-head__title">Orders</h1>
        {list && (
          <span className="page-head__meta">
            {list.synced_at
              ? `Synced with Etsy ${since(list.synced_at, now).toLowerCase()}`
              : "Not synced with Etsy yet"}
          </span>
        )}
        <div className="page-head__actions">
          <SyncButton onSynced={setList} />
        </div>
      </div>

      <div className="fu-tabs" role="tablist" aria-label="Orders">
        <button
          type="button"
          role="tab"
          id="orders-tab-orders"
          aria-controls="orders-panel-orders"
          aria-selected={tab === "orders"}
          className="fu-tab"
          onClick={() => pick("orders")}
        >
          Orders
          {list && list.needs_you > 0 && (
            <span className="co-nav-count fu-tab-count">{list.needs_you}</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          id="orders-tab-messages"
          aria-controls="orders-panel-messages"
          aria-selected={tab === "messages"}
          className="fu-tab"
          onClick={() => pick("messages")}
        >
          Follow-up messages
        </button>
      </div>

      {tab === "orders" ? (
        <div role="tabpanel" id="orders-panel-orders" aria-labelledby="orders-tab-orders">
          <OrdersTab orderList={orderList} />
        </div>
      ) : (
        <div role="tabpanel" id="orders-panel-messages" aria-labelledby="orders-tab-messages">
          <MessagesTab />
        </div>
      )}
    </>
  );
}
