import { type ReactNode, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { OrderPage } from "../../api/orders";
import { useNow } from "../../hooks/useNow";
import { useIsPhone } from "../../phone/usePhone";
import { BrandIcon } from "./BrandIcon";
import { dayHeading, daysAfter, monthDay, relativeDay, UNKNOWN } from "./orderText";
import { canExtend, EXTEND, type ShipBy } from "./extension";
import { ExtendShipBy } from "./ShipBy";
import { Margin } from "./ShipDates";
import { LINK } from "./ui";

const SOFT = "text-ink-muted";

interface Arrangement {
  sides: string;
  side: string;
  lines: string;
  verdict: string;
  picker: string;
}

/** Next to each other, how the dates compare across the full width under both. Where the column
 * is narrow the site's icon shrinks onto the name's line, which leaves the date the whole side. */
const DESKTOP: Arrangement = {
  sides: "grid grid-cols-[repeat(2,minmax(0,1fr))]",
  side: "grid min-w-0 grid-cols-[auto_minmax(0,1fr)] [align-content:start] items-center gap-x-[10px] gap-y-[2px] px-[12px] py-[10px] leading-[21px] [overflow-wrap:anywhere] not-first:border-l not-first:border-divider [&>img]:row-span-2 @max-[560px]:gap-x-[7px] @max-[560px]:px-[10px] @max-[560px]:[&>img]:row-span-1 @max-[560px]:[&>img]:size-[18px] @max-[560px]:[&>img]:rounded-[5px]",
  lines:
    "contents [&>:only-child]:row-span-2 @max-[560px]:[&>:only-child]:row-span-1 @max-[560px]:[&>:nth-child(2)]:col-span-2",
  verdict: "col-span-2 flex flex-wrap items-center justify-start gap-x-2 px-[12px] py-[6px]",
  picker: "px-[12px]",
};
/** Stacked upright, in a row sideways. */
const PHONE: Arrangement = {
  sides: "flex @max-[760px]:flex-col",
  side: "flex min-w-0 flex-1 items-center gap-[13px] px-[20px] py-[12px] not-first:border-l not-first:border-divider @max-[760px]:px-[14px] @max-[760px]:not-first:border-t @max-[760px]:not-first:border-l-0",
  lines: "grid min-w-0 gap-[2px] [overflow-wrap:anywhere]",
  verdict:
    "flex max-w-[230px] flex-none flex-col justify-center gap-x-2 px-[20px] py-[12px] @max-[760px]:max-w-none @max-[760px]:flex-row @max-[760px]:flex-wrap @max-[760px]:items-center @max-[760px]:justify-start @max-[760px]:px-[14px] @max-[760px]:py-[9px]",
  picker: "px-[14px]",
};

/** The order page's people and ship dates under its number: Etsy's side (who bought it, the
 * ship-by date), Printify's (who it goes to, when it will ship), then how the two dates compare.
 * A date not at risk can be moved from here; one at risk has the warning's card for that. */
export function OrderSides({ page }: { page: OrderPage }) {
  const [params] = useSearchParams();
  const [extending, setExtending] = useState(params.has(EXTEND));
  const at = useIsPhone() ? PHONE : DESKTOP;
  const { people, ship_by: shipBy } = page;
  const extendable = shipBy !== null && canExtend(shipBy);
  return (
    <section
      className="@container overflow-hidden rounded-md border border-divider bg-neutral-100 text-md leading-[1.4] [font-variant-numeric:tabular-nums]"
      aria-label="Buyer and ship dates"
    >
      <div className={at.sides}>
        <Side brand="etsy" at={at}>
          <Person name={people.buyer} is="Etsy buyer" />
          {shipBy && (
            <EtsyDate shipBy={shipBy}>
              {extendable && (
                <button
                  type="button"
                  className={LINK}
                  aria-expanded={extending}
                  onClick={() => setExtending(!extending)}
                >
                  Extend
                </button>
              )}
            </EtsyDate>
          )}
        </Side>
        <Side brand="printify" at={at}>
          <Person name={people.recipient} is="recipient" />
          {shipBy && <PrintifyDate shipBy={shipBy} />}
        </Side>
        {shipBy && (
          <Verdict
            shipBy={shipBy}
            at={at}
            onPress={extendable ? () => setExtending(!extending) : null}
          />
        )}
      </div>
      {shipBy && extendable && extending && (
        <div className={`grid gap-2 border-t border-divider py-3 ${at.picker}`}>
          <ExtendShipBy receipt={page.receipt} shipBy={shipBy} />
        </div>
      )}
    </section>
  );
}

function Side({
  brand,
  at,
  children,
}: {
  brand: "etsy" | "printify";
  at: Arrangement;
  children: ReactNode;
}) {
  return (
    <div className={at.side}>
      <BrandIcon brand={brand} large />
      <div className={at.lines}>{children}</div>
    </div>
  );
}

function Person({ name, is }: { name: string | null; is: string }) {
  return (
    <span>
      {name ? <b className="text-base font-semibold">{name}</b> : UNKNOWN}{" "}
      <span className={SOFT}>{is}</span>
    </span>
  );
}

/** A day from today, with its date beside it: a phone has no hover to show it. */
function When({ label, iso, late = false }: { label: string; iso: string; late?: boolean }) {
  const now = useNow();
  return (
    <>
      <span className={SOFT}>{label}</span>{" "}
      <b className={`text-base font-semibold ${late ? "text-danger-700" : ""}`}>
        {relativeDay(iso, now)}
      </b>{" "}
      <small className={`text-sm whitespace-nowrap ${SOFT}`}>{dayHeading(iso)}</small>
    </>
  );
}

/** How many days after Etsy's date Printify ships; negative when before, 0 with no date. */
function daysLate({ due, printify_ships_at: ships }: ShipBy): number {
  return ships ? daysAfter(ships, due) : 0;
}

function EtsyDate({ shipBy, children }: { shipBy: ShipBy; children: ReactNode }) {
  return (
    <span className="flex flex-wrap items-baseline gap-x-2">
      <span>
        <When label="Ship by" iso={shipBy.due} />
        {shipBy.moved_from && (
          <small
            className={`text-sm ${SOFT}`}
          >{` · moved from ${monthDay(shipBy.moved_from)}`}</small>
        )}
      </span>
      {children}
    </span>
  );
}

function PrintifyDate({ shipBy }: { shipBy: ShipBy }) {
  if (!shipBy.printify_ships_at)
    return <span className={shipBy.risk ? "text-danger-700" : SOFT}>No ship date yet</span>;
  return (
    <span>
      <When label="Will ship" iso={shipBy.printify_ships_at} late={daysLate(shipBy) > 0} />
    </span>
  );
}

/** "4 days late" on red or "3 days early" on green; nothing when neither is so. A late one that
 * can be moved from here opens the picker when pressed. */
function Verdict({
  shipBy,
  at,
  onPress,
}: {
  shipBy: ShipBy;
  at: Arrangement;
  onPress: (() => void) | null;
}) {
  const late = daysLate(shipBy);
  const { risk } = shipBy;
  if (late === 0 && !risk) return null;
  const bad = late > 0 || risk !== null;
  const why = late > 0 ? "after Etsy's ship-by date" : (risk ?? "before Etsy's ship-by date");
  const className = `${at.verdict} text-left [border:0] [font:inherit] ${bad ? "bg-[color-mix(in_srgb,var(--color-danger-700)_10%,var(--color-neutral-100))]" : "bg-[color-mix(in_srgb,var(--color-accent-2)_16%,var(--color-neutral-100))]"}`;
  const said = (
    <>
      <Margin late={late} risk={risk} />
      <small className={`text-sm ${SOFT}`}>{why}</small>
    </>
  );
  if (!bad || !onPress) return <div className={className}>{said}</div>;
  return (
    <button
      type="button"
      className={`${className} cursor-pointer hover:underline`}
      title="Move the ship-by date"
      onClick={onPress}
    >
      {said}
    </button>
  );
}
