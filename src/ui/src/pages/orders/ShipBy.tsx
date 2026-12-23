import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useState } from "react";
import { dismissShipBy, getShipByNote, recordShipBy, type OrderPage } from "../../api/orders";
import { ErrorText } from "../../components/ui/ErrorText";
import { errorMessage } from "../../errors";
import { blocked, type ShipBy } from "./extension";
import { scrollToOutgoing, useShipByDraft } from "./review";
import { ReviewButton } from "./ReviewButton";
import { dayHeading } from "./orderText";
import { NEXT, NEXT_BODY, NEXT_TITLE, WARN_ICON } from "./ui";
import { useReceiptAction } from "./useOrderPage";

const DAY = 86_400_000;

function choice(from: string, to: string): string {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / DAY);
  return `${dayHeading(to)} (+${days} day${days === 1 ? "" : "s"})`;
}

/** Picks the new date and puts its note at the timeline's end, where **Move date and send**
 * has the extension move the date on Etsy and message the buyer. The seller's
 * word covers a change made on Etsy by hand. */
export function ExtendShipBy({ page, shipBy }: { page: OrderPage; shipBy: ShipBy }) {
  const receipt = page.receipt;
  const { busy, refusal, run } = useReceiptAction(receipt);
  const { shipBy: drafted, review } = useShipByDraft();
  const [picked, setPicked] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState("");
  const why = blocked(shipBy);
  const to = picked ?? shipBy.suggested;
  if (why || !to) return <p className={NEXT_BODY}>{why}</p>;
  const waits = shipBy.held ?? null;
  const pick = (date: string) => {
    setPicked(date);
    if (drafted) review(null); // the note named the date it replaces
  };
  const draft = () => {
    setLoading(true);
    setFailed("");
    getShipByNote(receipt, to)
      .then((note) => {
        review({ from: shipBy.due, to, note });
        requestAnimationFrame(() => scrollToOutgoing());
      })
      .catch((error: unknown) => setFailed(errorMessage(error, "The note didn't load.")))
      .finally(() => setLoading(false));
  };
  return (
    <>
      <label className="inline-flex items-center gap-2 text-md font-semibold">
        <span>New date</span>
        <select
          className="input min-w-0 flex-1"
          value={to}
          disabled={waits !== null}
          onChange={(event) => pick(event.target.value)}
        >
          {shipBy.dates.map((date) => (
            <option key={date} value={date}>
              {choice(shipBy.due, date)}
            </option>
          ))}
        </select>
      </label>
      <ReviewButton label="Review the note" disabled={loading || waits !== null} onPress={draft} />
      <p className={NEXT_BODY}>
        {waits ?? "Etsy messages the buyer with the new date, and takes one change per order."}
      </p>
      <div className="quiet-ways">
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={busy}
          title="You moved it on Etsy yourself"
          onClick={() => void run(() => recordShipBy(receipt, to))}
        >
          <CheckIcon aria-hidden="true" /> I changed it on Etsy
        </button>
      </div>
      {(refusal || failed) && <ErrorText>{refusal || failed}</ErrorText>}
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
      className={`${NEXT} [--next-edge:var(--color-warning)]`}
      aria-label="Ship-by date at risk"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className={NEXT_TITLE}>
          <WarningIcon className={`${WARN_ICON} align-[-2px]`} weight="fill" aria-hidden="true" />{" "}
          Ship-by date at risk
        </h2>
        <button
          type="button"
          className="btn btn-ghost btn-sm flex-none"
          disabled={busy}
          title="No more warnings about this date"
          onClick={() => void run(() => dismissShipBy(page.receipt))}
        >
          Dismiss
        </button>
      </div>
      {shipBy.why && <p className={NEXT_BODY}>{shipBy.why}.</p>}
      <ExtendShipBy page={page} shipBy={shipBy} />
      {refusal && <ErrorText>{refusal}</ErrorText>}
    </section>
  );
}
