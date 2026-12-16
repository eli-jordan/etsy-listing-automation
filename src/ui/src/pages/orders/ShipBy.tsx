import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useState } from "react";
import { dismissShipBy, recordShipBy, type OrderPage } from "../../api/orders";
import { ErrorText } from "../../components/ui/ErrorText";
import { useIsPhone } from "../../phone/usePhone";
import { blocked, type ShipBy } from "./extension";
import { etsyShipByUrl } from "./links";
import { dayHeading } from "./orderText";
import { NEXT, NEXT_ACTIONS, NEXT_BODY, NEXT_TITLE, WARN_ICON } from "./ui";
import { useReceiptAction } from "./useOrderPage";

const DAY = 86_400_000;

function choice(from: string, to: string): string {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / DAY);
  return `${dayHeading(to)} (+${days} day${days === 1 ? "" : "s"})`;
}

/** Picks the new date, opens Etsy's dialog for it, and takes the seller's word for a change
 * the extension didn't see. */
export function ExtendShipBy({ receipt, shipBy }: { receipt: number; shipBy: ShipBy }) {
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
