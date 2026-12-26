import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { useCallback, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { FilterSearch } from "../components/FilterSearch";
import type { OrderRow } from "../api/orders";
import { useNow } from "../hooks/useNow";
import { FindInList } from "../phone/FindInList";
import { useIsPhone } from "../phone/usePhone";
import { MessagesTab } from "./followUps/MessagesTab";
import { NextCell, OrderKind } from "./orders/NextCell";
import { type OpenOrderMenu, OrderMenu } from "./orders/OrderMenu";
import { OrderPicture } from "./orders/OrderPicture";
import { OrderStatusTag } from "./orders/OrderStatusTag";
import { type HeadProps, type OrdersView, PhoneHead } from "./orders/PhoneHead";
import { PhoneOrders } from "./orders/PhoneOrders";
import { StageChain } from "./orders/StageChain";
import { since } from "./orders/orderText";
import { TwoNames } from "./orders/people";
import { ShipDates } from "./orders/ShipDates";
import { IntakeAlert, SyncButton } from "./orders/SyncOrders";
import { NAV_COUNT } from "./orders/ui";
import { GROUPS, useOrderFilters } from "./orders/useOrderFilters";
import { useOrderList } from "./orders/useOrderList";
import "./orders/orders.css";
import { EmptyState } from "../components/ui/EmptyState";
import { Tabs } from "../components/ui/Tabs";
import { usePageUsable } from "../telemetry/usable";

/** Done shows the latest few until the seller asks for the rest, or searches. */
const DONE_SHOWN = 8;

const CELL = "[overflow-wrap:anywhere]";
const HEAD = "whitespace-nowrap";

type ShowMenu = (menu: OpenOrderMenu) => void;

function OrderRows({ rows, showMenu }: { rows: OrderRow[]; showMenu: ShowMenu }) {
  const navigate = useNavigate();
  const now = useNow();
  return (
    <table className="listings co-table w-full table-fixed">
      <colgroup>
        <col style={{ width: "27%" }} />
        <col style={{ width: "27%" }} />
        <col />
        <col style={{ width: "156px" }} />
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
            onContextMenu={(event) => {
              event.preventDefault();
              showMenu({ row, x: event.clientX, y: event.clientY });
            }}
          >
            <td className={CELL}>
              <span className="flex items-center gap-3">
                <OrderPicture
                  row={row}
                  className="h-[44px] w-[44px] flex-none rounded-sm [@media(max-width:1100px)]:hidden"
                />
                <span className="min-w-0">
                  <Link
                    className="font-semibold no-underline [color:inherit] [font-variant-numeric:tabular-nums]"
                    to={`/orders/${row.receipt}`}
                    onClick={(event) => event.stopPropagation()}
                  >
                    #{row.receipt}
                  </Link>{" "}
                  <OrderKind custom={row.custom} />
                  <span className="my-[4px] block">
                    <TwoNames people={row.people} />
                  </span>
                  <span className="block text-sm text-ink-soft [overflow-wrap:anywhere]">
                    {[row.listing, row.variant, since(row.ordered_at, now)]
                      .filter(Boolean)
                      .join(" · ")}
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
            <td>
              <ShipDates row={row} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function DesktopGroups({
  rows,
  searching,
  showMenu,
}: {
  rows: OrderRow[];
  searching: boolean;
  showMenu: ShowMenu;
}) {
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
            <OrderRows rows={folded ? inGroup.slice(0, DONE_SHOWN) : inGroup} showMenu={showMenu} />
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

function OrdersTab({
  orderList,
  tools,
}: {
  orderList: ReturnType<typeof useOrderList>;
  /** The place in the phone's head for this tab's tool. */
  tools: HTMLElement | null;
}) {
  const { list, setList, error } = orderList;
  const phone = useIsPhone();
  const orders = useMemo(() => list?.orders ?? [], [list]);
  const filters = useOrderFilters(orders);
  const rows = orders.filter(filters.shown);
  const [menu, setMenu] = useState<OpenOrderMenu | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);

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
        <EmptyState title="No orders yet">
          Etsy orders appear here once they're paid, every hour or when you sync. Each one gets a
          note when it ships, a check-in once it arrives, and a review request if the buyer is
          happy.
        </EmptyState>
      )}

      {orders.length > 0 && (
        <>
          {phone ? (
            <>
              {tools &&
                createPortal(
                  <FindInList
                    label="orders"
                    placeholder="Order, buyer, item or pet"
                    filters={filters}
                    found={rows.length}
                    total={orders.length}
                  />,
                  tools,
                )}
              <PhoneOrders rows={rows} filters={filters} showMenu={setMenu} />
            </>
          ) : (
            <>
              <FilterSearch
                groups={filters.groups}
                query={filters.query}
                onQuery={filters.setQuery}
                label="orders"
                placeholder="Search by order, buyer, item or pet…"
                total={orders.length}
              />
              <DesktopGroups rows={rows} searching={filters.filtering} showMenu={setMenu} />
              {rows.length === 0 && <p className="text-ink-soft">No orders match.</p>}
            </>
          )}
          {menu && <OrderMenu menu={menu} onClose={closeMenu} />}
        </>
      )}
    </>
  );
}

/** The head on the desktop: the title, how long ago it synced and **Sync orders**, over the tabs. */
function DesktopHead({ list, setList, tab, pick }: HeadProps) {
  const now = useNow();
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

      <Tabs
        label="Orders"
        idPrefix="orders"
        value={tab}
        onChange={pick}
        tabs={[
          {
            id: "orders",
            label: (
              <>
                Orders
                {list && list.needs_you > 0 && (
                  <span className={`ml-0 ${NAV_COUNT}`}>{list.needs_you}</span>
                )}
              </>
            ),
          },
          { id: "messages", label: "Follow-up messages" },
        ]}
      />
    </>
  );
}

export function OrdersPage() {
  const orderList = useOrderList();
  const { list, setList } = orderList;
  const [params, setParams] = useSearchParams();
  const tab: OrdersView = params.get("tab") === "messages" ? "messages" : "orders";
  usePageUsable(tab === "orders" && list !== null);
  const phone = useIsPhone();
  const [tools, setTools] = useState<HTMLElement | null>(null);
  const pick = (next: OrdersView) =>
    setParams(next === "orders" ? {} : { tab: next }, { replace: true });
  const head = { list, setList, tab, pick };

  return (
    <>
      {phone ? <PhoneHead {...head} toolsRef={setTools} /> : <DesktopHead {...head} />}

      {tab === "orders" ? (
        <div role="tabpanel" id="orders-panel-orders" aria-labelledby="orders-tab-orders">
          <OrdersTab orderList={orderList} tools={tools} />
        </div>
      ) : (
        <div role="tabpanel" id="orders-panel-messages" aria-labelledby="orders-tab-messages">
          <MessagesTab />
        </div>
      )}
    </>
  );
}
