import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { PaintBrushIcon } from "@phosphor-icons/react/dist/csr/PaintBrush";
import { TShirtIcon } from "@phosphor-icons/react/dist/csr/TShirt";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { FilterSearch } from "../components/FilterSearch";
import { errorMessage } from "../errors";
import { useAddressFilters } from "../hooks/useAddressFilters";
import { type CardTint, ListCard, ListCards } from "../phone/ListCard";
import { orderImageUrl, type OrderRow } from "../api/orders";
import { useNow } from "../hooks/useNow";
import { useIsPhone } from "../phone/usePhone";
import { MessagesTab } from "./followUps/MessagesTab";
import { NextCell, OrderKind } from "./orders/NextCell";
import { OrderStatusTag } from "./orders/OrderStatusTag";
import { CompactStageChain, StageChain } from "./orders/StageChain";
import { buyerName, isPhotoAnswer, monthDay, since } from "./orders/orderText";
import { TwoNames } from "./orders/people";
import { ItemPicture } from "./orders/RegularOrder";
import { IntakeAlert, SyncButton } from "./orders/SyncOrders";
import { DONE, NAV_COUNT } from "./orders/ui";
import { useOrderList } from "./orders/useOrderList";
import { orderActions, type ListActs, type Run } from "./orders/orderSwipe";
import "./orders/orders.css";
import { EmptyState } from "../components/ui/EmptyState";
import { Tabs } from "../components/ui/Tabs";

const GROUPS = [
  { key: "needs_you", title: "Needs you", hint: "" },
  { key: "waiting", title: "Waiting", hint: "On the buyer, Printify or the parcel" },
  { key: "done", title: "Done", hint: "" },
] as const;

/** Done shows the latest few until the seller asks for the rest, or searches. */
const DONE_SHOWN = 8;

const names = (row: OrderRow) =>
  [row.buyer_first_name, row.recipient?.buyer, row.recipient?.name].filter((name): name is string =>
    Boolean(name),
  );

function matches(row: OrderRow, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === "") return true;
  const answers = Object.values(row.answers ?? {}).filter((answer) => !isPhotoAnswer(answer));
  return [String(row.receipt), ...names(row), row.listing, ...answers].some((text) =>
    text.toLowerCase().includes(needle),
  );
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

/** Etsy's date over Printify's estimate; a date at risk stands out, with why on hover. */
function ShipByCell({ row }: { row: OrderRow }) {
  if (!row.ship_by) return null;
  return (
    <>
      <span
        className={row.ship_by_risk ? "font-semibold text-warning-ink" : ""}
        title={row.ship_by_risk ?? undefined}
      >
        {monthDay(row.ship_by)}
        {row.ship_by_risk && (
          <WarningIcon
            className="ml-[4px] align-[-2px]"
            weight="fill"
            role="img"
            aria-label={`At risk: ${row.ship_by_risk}`}
          />
        )}
      </span>
      {row.printify_ships_at && (
        <span className="block text-sm text-ink-soft">
          Printify {monthDay(row.printify_ships_at)}
        </span>
      )}
    </>
  );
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
        <col style={{ width: "104px" }} />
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
                    {row.recipient ? (
                      <TwoNames
                        recipient={row.recipient}
                        after={` · ${since(row.ordered_at, now)}`}
                      />
                    ) : (
                      `${buyerName(row.buyer_first_name)} · ${since(row.ordered_at, now)}`
                    )}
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
              <ShipByCell row={row} />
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

const TYPE_LABELS: Record<string, string> = { custom: "Custom", regular: "Regular" };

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

function cardTint(row: OrderRow): CardTint {
  if (row.tone === "warn") return "warn";
  return row.group === "needs_you" ? "needs" : "quiet";
}

/** One order on the phone as a card: the stage chain and the status head it, then who, what
 * and what's next. The status, not the current stage's name: that names the step still to
 * come, so "Shipped" would head an order Printify hasn't shipped yet. Swiped, it offers what
 * its Next step can do from the list. */
function OrderCard({ row, acts }: { row: OrderRow; acts: Omit<ListActs, "open"> }) {
  const navigate = useNavigate();
  const open = () => navigate(`/orders/${row.receipt}`);
  const who = buyerName(row.buyer_first_name) || `#${row.receipt}`;
  return (
    <ListCard
      title={<CompactStageChain stages={row.stages} waiting={row.group === "waiting"} />}
      aside={<OrderStatusTag tone={row.tone} label={row.label} className="flex-none" />}
      tint={cardTint(row)}
      open={`/orders/${row.receipt}`}
      openLabel={`${who}: ${row.label}`}
      actions={orderActions(row, { ...acts, open })}
    >
      <span className="relative flex flex-none self-start">
        <Thumb row={row} size="h-[52px] w-[52px]" />
        <KindBadge custom={row.custom} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-[1px]">
        <span className="flex items-baseline justify-between gap-[8px]">
          <strong>{who}</strong>
          {row.ship_by && (
            <span
              className={`flex-none text-sm font-semibold [font-variant-numeric:tabular-nums] ${row.ship_by_risk ? "text-warning-ink" : "text-ink-muted"}`}
            >
              Ship by {monthDay(row.ship_by)}
            </span>
          )}
        </span>
        {row.recipient && (
          <span className="text-md text-ink-soft">
            <TwoNames recipient={row.recipient} />
          </span>
        )}
        <span className="text-md text-ink-soft">
          {[row.listing, row.variant].filter(Boolean).join(" · ")}
        </span>
        <span
          className={`mt-[3px] text-md ${row.tone === "warn" ? "text-warning-ink italic" : ""}`}
        >
          {row.next}
        </span>
      </span>
    </ListCard>
  );
}

/** The phone's list (interactions, *Phone*): one swipeable card per order. */
function PhoneOrders({ rows, label }: { rows: OrderRow[]; label: string }) {
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const run: Run = (action) => {
    setError("");
    setNote("");
    action().catch((failure: unknown) => setError(errorMessage(failure, "That didn't work.")));
  };
  const notify = (text: string) => {
    setError("");
    setNote(text);
  };
  return (
    <>
      {error && (
        <p className="app__status" role="alert">
          {error}
        </p>
      )}
      {note && (
        <p className={DONE} role="status">
          <CheckIcon weight="bold" aria-hidden="true" /> {note}
        </p>
      )}
      <ListCards label={label}>
        {rows.map((row) => (
          <OrderCard key={row.receipt} row={row} acts={{ run, notify }} />
        ))}
      </ListCards>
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

/** The list's filters, in the address: `?status=`, `?type=` and `?listing=` (the Listings
 * page's orders link). A bare address shows what needs the seller on a phone, when anything
 * does, and every order on the desktop, which groups them. */
function useOrderFilters(orders: OrderRow[]) {
  const { filter, query, setQuery } = useAddressFilters();
  const phone = useIsPhone();
  const fallback = phone && orders.some(needsYou) ? "needs_you" : "all";
  const custom = orders.filter((row) => row.custom);
  const listings = [...new Set(custom.map((row) => row.listing))].sort();
  const groups = [
    filter("status", "Status", orders, (row) => row.group, GROUP_LABELS, fallback),
    filter("type", "Type", orders, typeOf, TYPE_LABELS),
    filter(
      "listing",
      "Custom listing",
      custom,
      (row) => row.listing,
      Object.fromEntries(listings.map((name) => [name, name])),
    ),
  ];
  const [status, type, listing] = groups.map((group) => group.value);
  const shown = (row: OrderRow) =>
    matches(row, query) &&
    (status === "all" || row.group === status) &&
    (type === "all" || typeOf(row) === type) &&
    (listing === "all" || (row.custom && row.listing === listing));
  const filtering = query.trim() !== "" || groups.some((group) => group.value !== "all");
  const label = `${status === "all" ? "All" : (GROUP_LABELS[status as Group] ?? status)} orders`;
  return { groups, query, setQuery, shown, filtering, label };
}

const typeOf = (row: OrderRow) => (row.custom ? "custom" : "regular");

const needsYou = (row: OrderRow) => row.group === "needs_you";

function OrdersTab({ orderList }: { orderList: ReturnType<typeof useOrderList> }) {
  const { list, setList, error } = orderList;
  const phone = useIsPhone();
  const orders = useMemo(() => list?.orders ?? [], [list]);
  const { groups, query, setQuery, shown, filtering, label } = useOrderFilters(orders);
  const rows = orders.filter(shown);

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
          <FilterSearch
            groups={groups}
            query={query}
            onQuery={setQuery}
            label="orders"
            placeholder="Search by order, buyer, item or pet…"
            total={orders.length}
          />
          {phone ? (
            <PhoneOrders rows={rows} label={label} />
          ) : (
            <DesktopGroups rows={rows} searching={filtering} />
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
  const phone = useIsPhone();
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
          <SyncButton onSynced={setList} pinned={phone} />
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
