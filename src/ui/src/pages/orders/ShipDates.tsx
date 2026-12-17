import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { OrderRow } from "../../api/orders";
import { useNow } from "../../hooks/useNow";
import { BrandIcon } from "./BrandIcon";
import { EXTEND } from "./extension";
import { dayHeading, daysAfter, relativeDay } from "./orderText";

const LINE = "flex items-center gap-[6px] whitespace-nowrap [&>svg]:size-[16px] [&>svg]:flex-none";

/** When Etsy expects the order to ship and when Printify says it will, each by its site's
 * favicon, as days from today with the date itself on hover. Printify's turns red when it is the
 * later, with by how much, which opens the order with its ship-by date ready to move; when it is
 * the sooner, how early is in green. `across` sets them side by side, for the phone's card. */
export function ShipDates({ row, across = false }: { row: OrderRow; across?: boolean }) {
  const now = useNow();
  if (!row.ship_by) return null;
  const late = row.printify_ships_at ? daysAfter(row.printify_ships_at, row.ship_by) : 0;
  const risk = row.ship_by_risk;
  return (
    <span
      className={`flex text-sm [font-variant-numeric:tabular-nums] ${across ? "flex-wrap gap-x-[14px] gap-y-[2px]" : "flex-col gap-[4px]"}`}
    >
      <span className={LINE} title={`Etsy's ship-by date: ${dayHeading(row.ship_by)}`}>
        <BrandIcon brand="etsy" />
        <Who across={across}>Etsy</Who>
        <b className="font-semibold">{relativeDay(row.ship_by, now)}</b>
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
          <Who across={across}>Printify</Who>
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

/** Stacked, the names share a width so the dates line up. */
function Who({ across, children }: { across: boolean; children: ReactNode }) {
  return <span className={`text-ink-muted ${across ? "" : "w-[48px]"}`}>{children}</span>;
}

const days = (count: number) => (count === 1 ? "1 day" : `${count} days`);

/** How Printify's date compares with Etsy's. An order at risk for another reason, such as one on
 * hold, is never called early. */
export function Margin({ late, risk }: { late: number; risk: string | null }) {
  if (late <= 0 && !risk)
    return late === 0 ? null : (
      <span className={`${LINE} font-semibold text-accent-2-700`}>
        <CheckCircleIcon weight="fill" aria-hidden="true" />
        {days(-late)} early
      </span>
    );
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
