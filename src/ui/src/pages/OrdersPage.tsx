import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { PaintBrushIcon } from "@phosphor-icons/react/dist/csr/PaintBrush";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { TShirtIcon } from "@phosphor-icons/react/dist/csr/TShirt";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { orderImageUrl, type OrderRow } from "../api/orders";
import { useNow } from "../hooks/useNow";
import { useIsPhone } from "../phone/usePhone";
import { MessagesTab } from "./followUps/MessagesTab";
import { NextCell, OrderKind } from "./orders/NextCell";
import { OrderStatusTag } from "./orders/OrderStatusTag";
import { CompactStageChain, StageChain } from "./orders/StageChain";
import { buyerName, isPhotoAnswer, monthDay, since } from "./orders/orderText";
import { ItemPicture } from "./orders/RegularOrder";
import { IntakeAlert, SyncButton } from "./orders/SyncOrders";
import { NAV_COUNT } from "./orders/ui";
import { useOrderList } from "./orders/useOrderList";
import { StatusChips } from "./phoneLists/StatusChips";
import { SEARCH, TOOLBAR } from "./phoneLists/styles";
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

const THUMB = "flex-none rounded-sm";
const PHOTO = `${THUMB} bg-neutral-200 object-cover`;

/** `size` is the picture's width and height. */
function Thumb({ row, size }: { row: OrderRow; size: string }) {
  if (row.photo)
    return (
      <img
        className={`${PHOTO} ${size}`}
        src={orderImageUrl(row.receipt, row.photo, "thumbnail")}
        alt=""
      />
    );
  if (!row.custom)
    return (
      <ItemPicture
        listing={row.design}
        variant={row.variant}
        imageUrl={row.listing_image_url}
        className={`${THUMB} bg-neutral-100 object-contain ${size}`}
      />
    );
  return <span className={`${PHOTO} ${size}`} aria-hidden="true" />;
}

const CELL = "[overflow-wrap:anywhere]";
const HEAD = "whitespace-nowrap";

function OrderRows({ rows }: { rows: OrderRow[] }) {
  const navigate = useNavigate();
  const now = useNow();
  return (
    <table className="listings co-table w-full table-fixed">
      <colgroup>
        <col style={{ width: "25%" }} />
        <col style={{ width: "30%" }} />
        <col />
        <col style={{ width: "72px" }} />
      </colgroup>
      <thead>
        <tr>
          <th className={HEAD}>Order</th>
          <th className={HEAD}>Status</th>
          <th className={HEAD}>Next</th>
          <th className={HEAD}>Ship by</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr
            key={row.receipt}
            className="co-row cursor-pointer [&:hover>td]:bg-[color-mix(in_srgb,var(--color-surface)_55%,transparent)]"
            onClick={() => navigate(`/orders/${row.receipt}`)}
          >
            <td className={CELL}>
              <span className="flex items-center gap-3">
                <Thumb row={row} size="h-[44px] w-[44px] [@media(max-width:1100px)]:hidden" />
                <span className="min-w-0">
                  <Link
                    className="font-semibold no-underline [color:inherit] [font-variant-numeric:tabular-nums]"
                    to={`/orders/${row.receipt}`}
                    onClick={(event) => event.stopPropagation()}
                  >
                    #{row.receipt}
                  </Link>{" "}
                  <OrderKind custom={row.custom} />
                  <br />
                  <span className="text-ink-soft text-sm">
                    {`${buyerName(row.buyer_first_name)} · ${since(row.ordered_at, now)}`}
                  </span>
                  <span className="block text-sm text-ink-soft [overflow-wrap:anywhere]">
                    {[row.listing, row.variant].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </span>
            </td>
            <td className={CELL}>
              <span className="flex flex-col items-start gap-[7px]">
                <OrderStatusTag tone={row.tone} label={row.label} wrap />
                <StageChain stages={row.stages} waiting={row.group === "waiting"} />
              </span>
            </td>
            <td className={`text-sm ${CELL}`}>
              <NextCell row={row} />
            </td>
            <td className={`whitespace-nowrap [font-variant-numeric:tabular-nums] ${CELL}`}>
              {row.ship_by ? monthDay(row.ship_by) : ""}
            </td>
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

/** Custom or regular as a badge on the picture's corner. */
function KindBadge({ custom }: { custom: boolean }) {
  return (
    <span
      className={`absolute right-[-5px] bottom-[-5px] grid h-[20px] w-[20px] place-items-center rounded-[50%] [border:2px_solid_var(--color-surface)] [&>svg]:h-[11px] [&>svg]:w-[11px] ${custom ? "bg-[color-mix(in_srgb,var(--color-accent-2)_25%,var(--color-bg))] text-accent-2-800" : "bg-neutral-200 text-text"}`}
      title={custom ? "Custom" : "Regular"}
    >
      {custom ? <PaintBrushIcon weight="bold" /> : <TShirtIcon weight="bold" />}
    </span>
  );
}

/** One order on the phone as a card: the stage chain and the status head it, then who, what
 * and what's next. The status, not the current stage's name: that names the step still to
 * come, so "Shipped" would head an order Printify hasn't shipped yet. A message due now has its own Send button,
 * which opens the order, where the message is copied and opened in the Sell on Etsy app. */
function cardTint(row: OrderRow): string {
  if (row.tone === "warn")
    return "bg-[color-mix(in_srgb,var(--color-warning)_16%,var(--color-bg))]";
  return row.group === "needs_you"
    ? "bg-[color-mix(in_srgb,var(--color-accent)_9%,var(--color-bg))]"
    : "bg-ink-4";
}

function OrderCard({ row }: { row: OrderRow }) {
  const navigate = useNavigate();
  const open = () => navigate(`/orders/${row.receipt}`);
  return (
    <li className="relative overflow-hidden rounded-[12px] border border-divider bg-surface">
      <button
        type="button"
        className="block w-full cursor-pointer rounded-none p-0 text-left [border:0] [background:transparent] [color:inherit] [font:inherit] [-webkit-tap-highlight-color:transparent] active:[background:color-mix(in_srgb,var(--color-text)_4%,transparent)]"
        onClick={open}
      >
        <span
          className={`flex items-center justify-between gap-[8px] px-[12px] py-[8px] [border-bottom:1px_solid_var(--color-divider)] ${cardTint(row)}`}
        >
          <CompactStageChain stages={row.stages} waiting={row.group === "waiting"} />
          <OrderStatusTag tone={row.tone} label={row.label} className="flex-none" />
        </span>
        <span className="flex gap-[12px] px-[12px] pt-[10px] pb-[4px]">
          <span className="relative flex flex-none self-start">
            <Thumb row={row} size="h-[52px] w-[52px]" />
            <KindBadge custom={row.custom} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-[1px]">
            <span className="flex items-baseline justify-between gap-[8px]">
              <strong>{buyerName(row.buyer_first_name) || `#${row.receipt}`}</strong>
              {row.ship_by && (
                <span className="flex-none text-sm font-semibold text-ink-muted [font-variant-numeric:tabular-nums]">
                  Ship by {monthDay(row.ship_by)}
                </span>
              )}
            </span>
            <span className="text-md text-ink-soft">
              {[row.listing, row.variant].filter(Boolean).join(" · ")}
            </span>
            <span
              className={`mt-[3px] text-md ${row.tone === "warn" ? "text-warning-ink italic" : ""}`}
            >
              {row.next}
            </span>
          </span>
        </span>
        {row.follow_up?.due && ( // Room under the body for the Send button, which can't sit inside the card's own button.
          <span className="block min-h-[44px]" aria-hidden="true" />
        )}
      </button>
      {row.follow_up?.due && (
        <button
          type="button"
          className="btn btn-primary btn-sm absolute right-[12px] bottom-[8px]"
          onClick={open}
        >
          <PaperPlaneTiltIcon aria-hidden="true" />
          Send
        </button>
      )}
    </li>
  );
}

/** The phone's list (interactions, *Phone*): one card per order under the status chips, on
 * what needs you until the seller picks another chip. */
function PhoneOrders({ rows }: { rows: OrderRow[] }) {
  const [picked, setPicked] = useState<"all" | Group | null>(null);
  const filter = picked ?? (rows.some((row) => row.group === "needs_you") ? "needs_you" : "all");
  const listed = rows.filter((row) => filter === "all" || row.group === filter);
  return (
    <>
      <div className="mb-2">
        <StatusChips
          statuses={rows.map((row) => row.group)}
          labels={GROUP_LABELS}
          value={filter}
          onChange={setPicked}
        />
      </div>
      <ul
        className="m-0 flex list-none flex-col gap-[10px] px-0 pt-[4px] pb-[12px]"
        aria-label={`${filter === "all" ? "All" : GROUP_LABELS[filter]} orders`}
      >
        {listed.map((row) => (
          <OrderCard key={row.receipt} row={row} />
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
          <section key={key} className="mt-6 first-of-type:mt-0" aria-label={title}>
            <div className="mb-2 flex items-baseline gap-2">
              <h2 className="m-0 font-heading text-lg [font-weight:var(--font-heading-weight)]">
                {title}
              </h2>
              <span className="text-ink-soft [font-variant-numeric:tabular-nums]">
                {inGroup.length}
              </span>
              {hint && <span className="ml-1 text-sm text-ink-soft">{hint}</span>}
            </div>
            <OrderRows rows={folded ? inGroup.slice(0, DONE_SHOWN) : inGroup} />
            {folded && (
              <button type="button" className="btn btn-ghost mt-2" onClick={() => setAllDone(true)}>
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
        <p className="app__status m-0" role="alert">
          The last sync couldn't finish everything: {list.sync_error}
        </p>
      )}
      {list?.extension_alert && (
        <p className="app__status m-0" role="alert">
          {list.extension_alert}
        </p>
      )}

      {list && orders.length === 0 && (
        <div className="flex flex-col items-start gap-2 py-6">
          <p className="m-0 text-lg font-bold">No orders yet</p>
          <p className="text-ink-soft text-sm">
            Etsy orders appear here once they're paid, every hour or when you sync. Each one gets a
            note when it ships, a check-in once it arrives, and a review request if the buyer is
            happy.
          </p>
        </div>
      )}

      {orders.length > 0 && (
        <>
          <div className={TOOLBAR}>
            <input
              className={SEARCH}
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
                  className="input min-w-[180px]"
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
          {rows.length === 0 && <p className="text-ink-soft">No orders match.</p>}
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

      <div className="line-tabs" role="tablist" aria-label="Orders">
        <button
          type="button"
          role="tab"
          id="orders-tab-orders"
          aria-controls="orders-panel-orders"
          aria-selected={tab === "orders"}
          className="line-tab"
          onClick={() => pick("orders")}
        >
          Orders
          {list && list.needs_you > 0 && (
            <span className={`ml-0 ${NAV_COUNT}`}>{list.needs_you}</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          id="orders-tab-messages"
          aria-controls="orders-panel-messages"
          aria-selected={tab === "messages"}
          className="line-tab"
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
