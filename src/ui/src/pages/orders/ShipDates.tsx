import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { TruckIcon } from "@phosphor-icons/react/dist/csr/Truck";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { OrderRow } from "../../api/orders";
import { useNow } from "../../hooks/useNow";
import { BrandIcon } from "./BrandIcon";
import { EXTEND } from "./extension";
import { dayHeading, daysAfter, monthDay, relativeDay } from "./orderText";

const DATES = "flex flex-col gap-[4px] text-sm [font-variant-numeric:tabular-nums]";
const LINE = "flex items-center gap-[6px] whitespace-nowrap [&>svg]:size-[16px] [&>svg]:flex-none";

/** The Ship by column: both dates while the order waits to ship, then when it shipped. */
export function ShipDates({ row }: { row: OrderRow }) {
  if (row.shipped_at) return <Shipped at={row.shipped_at} due={row.ship_by} />;
  return row.ship_by ? <Expected row={row} due={row.ship_by} /> : null;
}

/** The day an order shipped and how that compares with Etsy's ship-by date, when it's known. */
function Shipped({ at, due }: { at: string; due: string | null }) {
  return (
    <span className={DATES}>
      <span className={LINE} title={`Shipped: ${dayHeading(at)}`}>
        <TruckIcon className="text-ink-muted" aria-hidden="true" />
        <span className="text-ink-muted">Shipped</span>{" "}
        <b className="font-semibold">{monthDay(at)}</b>
      </span>
      {due && (
        <span title={`Etsy's ship-by date: ${dayHeading(due)}`}>
          {daysAfter(at, due) === 0 ? (
            <Good>On time</Good>
          ) : (
            <Margin late={daysAfter(at, due)} risk={null} />
          )}
        </span>
      )}
    </span>
  );
}

/** When Etsy expects the order to ship and when Printify says it will, each by its site's
 * favicon, as days from today with the date itself on hover. Printify's turns red when it is the
 * later, with by how much, which opens the order with its ship-by date ready to move; when it is
 * the sooner, how early is in green. */
function Expected({ row, due }: { row: OrderRow; due: string }) {
  const now = useNow();
  const late = row.printify_ships_at ? daysAfter(row.printify_ships_at, due) : 0;
  const risk = row.ship_by_risk;
  return (
    <span className={DATES}>
      <span className={LINE} title={`Etsy's ship-by date: ${dayHeading(due)}`}>
        <BrandIcon brand="etsy" />
        <Who>Etsy</Who>
        <b className="font-semibold">{relativeDay(due, now)}</b>
      </span>
      {(row.printify_ships_at || risk) && (
        <span
          className={`${LINE} ${late > 0 ? "text-danger-700" : ""}`}
          title={
            row.printify_ships_at
              ? `Printify expects to ship it: ${dayHeading(row.printify_ships_at)}`
              : "Printify gives no ship date"
          }
        >
          <BrandIcon brand="printify" />
          <Who>Printify</Who>
          {row.printify_ships_at ? (
            <b className="font-semibold">{relativeDay(row.printify_ships_at, now)}</b>
          ) : (
            <span className="text-ink-soft">No date</span>
          )}
        </span>
      )}
      {late > 0 || risk ? (
        <Link
          className="relative z-[2] self-start text-inherit no-underline hover:underline"
          to={`/orders/${row.receipt}?${EXTEND}`}
          title="Move the ship-by date"
          onClick={(event) => event.stopPropagation()}
        >
          <Margin late={late} risk={risk} />
        </Link>
      ) : (
        <Margin late={late} risk={risk} />
      )}
    </span>
  );
}

/** The names share a width so the dates line up. */
function Who({ children }: { children: ReactNode }) {
  return <span className="w-[48px] text-ink-muted">{children}</span>;
}

const days = (count: number) => (count === 1 ? "1 day" : `${count} days`);

function Good({ children }: { children: ReactNode }) {
  return (
    <span className={`${LINE} font-semibold text-accent-2-700`}>
      <CheckCircleIcon weight="fill" aria-hidden="true" />
      <span>{children}</span>
    </span>
  );
}

/** How Printify's date compares with Etsy's. An order at risk for another reason, such as one on
 * hold, is never called early. */
export function Margin({ late, risk }: { late: number; risk: string | null }) {
  if (late <= 0 && !risk) return late === 0 ? null : <Good>{days(-late)} early</Good>;
  return (
    <span className={`${LINE} font-semibold text-danger-700`} title={risk ?? undefined}>
      <WarningIcon
        weight="fill"
        {...(risk ? { role: "img", "aria-label": `At risk: ${risk}` } : { "aria-hidden": true })}
      />
      {late > 0 ? `${days(late)} late` : "At risk"}
    </span>
  );
}
