import { useState } from "react";
import { DesignThumb } from "../../components/ListingHover";
import { STATUS_LABELS, StatusTag } from "../../components/StatusTag";
import type { ListingStatus, ListingSummary } from "../../types";
import type { Gesture } from "../listingLifecycle";
import { CustomTag, OrdersLink } from "../listings/customListings";
import type { OrderCount } from "../listings/listingKinds";
import { ActionSheet } from "./ActionSheet";
import { rowActions } from "./rowActions";
import { StatusChips } from "./StatusChips";
import { LIST, ROW, ROW_MAIN, ROW_MORE, ROW_NAME, ROW_SUB, ROW_TEXT } from "./styles";

function IssueBadge({ row }: { row: ListingSummary }) {
  if (row.issue_counts.block > 0) {
    return <span className="tab-badge tab-badge--block">{row.issue_counts.block}</span>;
  }
  if (row.issue_counts.warn > 0) {
    return <span className="tab-badge tab-badge--warn">{row.issue_counts.warn}</span>;
  }
  return null;
}

/** Each row opens its listing; a custom listing with open orders has a second line under
 * it, outside the row's button, that opens Custom orders on that listing. */
export function PhoneListingList({
  rows,
  orders,
  onOpen,
  onGesture,
}: {
  rows: ListingSummary[];
  orders?: Map<string, OrderCount>;
  onOpen: (row: ListingSummary) => void;
  onGesture: (row: ListingSummary, gesture: Gesture) => void;
}) {
  const [sheetFor, setSheetFor] = useState<ListingSummary | null>(null);
  const sheetActions = sheetFor === null ? [] : rowActions(sheetFor, onGesture);

  return (
    <>
      <ul className={LIST} aria-label="Listings">
        {rows.map((row) => {
          const actions = rowActions(row, onGesture);
          const count = row.kind === "custom" ? orders?.get(row.name) : undefined;
          return (
            <li key={row.name} className={ROW}>
              <button type="button" className={ROW_MAIN} onClick={() => onOpen(row)}>
                <DesignThumb design={row.design} />
                <span className={ROW_TEXT}>
                  <span className={ROW_NAME}>{row.name}</span>
                  <span className={ROW_SUB}>
                    <IssueBadge row={row} />
                    {row.kind === "custom" && <CustomTag />}
                    {row.garment_profile}
                  </span>
                </span>
                <StatusTag status={row.status} />
              </button>
              {actions.length > 0 && (
                <button
                  type="button"
                  className={ROW_MORE}
                  aria-label={`More actions for ${row.name}`}
                  onClick={() => setSheetFor(row)}
                >
                  <span aria-hidden="true">⋯</span>
                </button>
              )}
              {count !== undefined && count.open > 0 && (
                <div className="basis-full mt-[-6px] pt-0 pr-3 pb-[8px] pl-[calc(var(--space-3)+44px+var(--space-3))]">
                  <OrdersLink listing={row.name} count={count} className="min-h-[36px] px-0" />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {sheetFor !== null && (
        <ActionSheet
          title={sheetFor.name}
          actions={sheetActions}
          onClose={() => setSheetFor(null)}
        />
      )}
    </>
  );
}

export function PhoneStatusChips<F extends "all" | ListingStatus>({
  listings,
  value,
  onChange,
}: {
  listings: ListingSummary[];
  value: F;
  onChange: (next: F) => void;
}) {
  return (
    <StatusChips
      statuses={listings.map((listing) => listing.status)}
      labels={STATUS_LABELS}
      value={value}
      onChange={(next) => onChange(next as F)}
    />
  );
}
