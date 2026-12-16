import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useState } from "react";
import { dismissShipBy, recordShipBy, type OrderPage } from "../../api/orders";
import { ErrorText } from "../../components/ui/ErrorText";
import { useIsPhone } from "../../phone/usePhone";
import { etsyShipByUrl } from "./links";
import { dayHeading, monthDay } from "./orderText";
import { LINK, NEXT, NEXT_ACTIONS, NEXT_BODY, NEXT_TITLE, WARN_ICON } from "./ui";
import { useReceiptAction } from "./useOrderPage";

type ShipBy = NonNullable<OrderPage["ship_by"]>;

const DAY = 86_400_000;

function choice(from: string, to: string): string {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / DAY);
  return `${dayHeading(to)} (+${days} day${days === 1 ? "" : "s"})`;
}

/** Why the date can't move now, or null while it can. */
function blocked(shipBy: ShipBy): string | null {
  if (shipBy.moved_from)
    return "You already moved this date, and Etsy takes one change per order. Message the buyer instead.";
  if (!shipBy.can_extend)
    return "The date has passed, so Etsy no longer lets you move it. Message the buyer instead.";
  if (shipBy.dates.length === 0)
    return "Etsy moves a date by at most 21 days, and Printify expects to ship it after that.";
  return null;
}

/** Picks the new date, opens Etsy's dialog for it, and takes the seller's word for a change
 * the extension didn't see. */
function ExtendShipBy({ receipt, shipBy }: { receipt: number; shipBy: ShipBy }) {
  const { busy, refusal, run } = useReceiptAction(receipt);
  const phone = useIsPhone();
  const [picked, setPicked] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);
  const why = blocked(shipBy);
  const to = picked ?? shipBy.suggested;
  if (why || !to) return <p className={NEXT_BODY}>{why}</p>;
  const after = phone
    ? `In Etsy, open the order's menu, choose Update ship by date and pick ${dayHeading(to)}.`
    : "Studio assist fills in the date and your message. Check them, then press Update and message buyer.";
  return (
    <>
      <div className={`items-center ${NEXT_ACTIONS}`}>
        <label className="inline-flex items-center gap-2 text-md font-semibold">
          <span>New date</span>
          <select className="input" value={to} onChange={(event) => setPicked(event.target.value)}>
            {shipBy.dates.map((date) => (
              <option key={date} value={date}>
                {choice(shipBy.due, date)}
              </option>
            ))}
          </select>
        </label>
        <a
          className="btn btn-primary"
          href={etsyShipByUrl(receipt, to)}
          target="_blank"
          rel="noreferrer"
          onClick={() => setOpened(true)}
        >
          <ArrowSquareOutIcon aria-hidden="true" /> Extend on Etsy
        </a>
      </div>
      <p className={NEXT_BODY}>
        {opened
          ? after
          : "Etsy messages the buyer with the new date, and takes one change per order."}
      </p>
      {opened && (
        <div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={busy}
            onClick={() => void run(() => recordShipBy(receipt, to))}
          >
            <CheckIcon aria-hidden="true" /> I changed it on Etsy
          </button>
        </div>
      )}
      {refusal && <ErrorText>{refusal}</ErrorText>}
    </>
  );
}

/** The late warning, above the Next card or in its place: why, and the date to move to. */
export function ShipByCard({ page }: { page: OrderPage }) {
  const { busy, refusal, run } = useReceiptAction(page.receipt);
  const shipBy = page.ship_by;
  if (!shipBy?.risk) return null;
  return (
    <section
      className={`${NEXT} [border-left-color:var(--color-warning)]`}
      aria-label="Ship-by date at risk"
    >
      <h2 className={NEXT_TITLE}>
        <WarningIcon className={WARN_ICON} weight="fill" aria-hidden="true" /> Ship-by date at risk
      </h2>
      <p className={NEXT_BODY}>
        {shipBy.risk}. Etsy's ship-by date is {dayHeading(shipBy.due)}.
      </p>
      <ExtendShipBy receipt={page.receipt} shipBy={shipBy} />
      <div>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={busy}
          title="No more warnings about this date"
          onClick={() => void run(() => dismissShipBy(page.receipt))}
        >
          Dismiss
        </button>
      </div>
      {refusal && <ErrorText>{refusal}</ErrorText>}
    </section>
  );
}

/** The order's dates while it waits to ship: Etsy's, with a way to move it before it is at
 * risk, and Printify's. */
export function ShipByFacts({ page }: { page: OrderPage }) {
  const [open, setOpen] = useState(false);
  const shipBy = page.ship_by;
  if (!shipBy) return null;
  const extendable = !shipBy.risk && blocked(shipBy) === null;
  return (
    <>
      <dt>Ship by</dt>
      <dd>
        {monthDay(shipBy.due)}
        {shipBy.moved_from && (
          <span className="text-ink-soft">{` · moved from ${monthDay(shipBy.moved_from)}`}</span>
        )}
        {extendable && (
          <button
            type="button"
            className={`${LINK} ml-2`}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            Extend
          </button>
        )}
        {extendable && open && (
          <div className="mt-2 grid gap-2">
            <ExtendShipBy receipt={page.receipt} shipBy={shipBy} />
          </div>
        )}
      </dd>
      <dt>Printify ships</dt>
      <dd>
        {shipBy.printify_ships_at ? (
          `${monthDay(shipBy.printify_ships_at)} (estimate)`
        ) : (
          <span className="text-ink-soft">No date yet</span>
        )}
      </dd>
    </>
  );
}
