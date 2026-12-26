import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { useState } from "react";
import type { OrderRow } from "../../api/orders";
import { errorMessage } from "../../errors";
import { Narrowed } from "../../phone/FindInList";
import { PictureCards } from "../../phone/PictureCard";
import { type CardLook, lookOf } from "./cardText";
import { OrderCard } from "./OrderCard";
import type { OpenOrderMenu } from "./OrderMenu";
import type { Run } from "./orderSwipe";
import { DONE } from "./ui";
import { GROUPS, type OrderFilters } from "./useOrderFilters";

/** Late orders, then ones that need a look, then the rest as the server sends them. */
const URGENCY: Record<CardLook, number> = {
  late: 0,
  warn: 1,
  needs_you: 2,
  waiting: 2,
  done: 2,
};

const byUrgency = (a: OrderRow, b: OrderRow) => URGENCY[lookOf(a)] - URGENCY[lookOf(b)];

/** The phone's list (interactions, *Phone*): one swipeable card per order, under its status and
 * how many orders shown have it. */
export function PhoneOrders({
  rows,
  filters,
  showMenu,
}: {
  rows: OrderRow[];
  filters: OrderFilters;
  showMenu: (menu: OpenOrderMenu) => void;
}) {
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
  // The headings say the status.
  const [, ...others] = filters.groups;
  return (
    <>
      <Narrowed filters={{ ...filters, groups: others }} />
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
      {GROUPS.map(({ key, title }) => {
        const inGroup = rows.filter((row) => row.group === key).sort(byUrgency);
        if (inGroup.length === 0) return null;
        return (
          <section key={key} className="mt-4 first-of-type:mt-2" aria-label={title}>
            <h2 className="mx-[2px] mt-0 mb-[9px] text-[17px] leading-none tracking-[-0.01em] text-ink-muted">
              {title}{" "}
              <span className="ml-[3px] font-body text-base leading-none font-semibold text-accent-700 [font-variant-numeric:tabular-nums]">
                {inGroup.length}
              </span>
            </h2>
            <PictureCards label={`${title} orders`}>
              {inGroup.map((row) => (
                <OrderCard
                  key={row.receipt}
                  row={row}
                  acts={{ run, notify }}
                  onHold={(x, y) => showMenu({ row, x, y })}
                />
              ))}
            </PictureCards>
          </section>
        );
      })}
      {rows.length === 0 && (
        <div className="mt-6 flex flex-col items-center gap-3">
          <p className="m-0 text-ink-soft">No orders match.</p>
          <button type="button" className="btn btn-secondary" onClick={filters.clear}>
            Clear search and filters
          </button>
        </div>
      )}
    </>
  );
}
