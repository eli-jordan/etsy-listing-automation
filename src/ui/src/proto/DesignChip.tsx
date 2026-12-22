/* eslint-disable sonarjs/no-nested-conditional -- throwaway prototype, never merged */
import { useState, type ReactNode } from "react";
import { listingDesignThumbnailUrl } from "../api/listings";
import { refName } from "../media";
import { representative } from "../pages/editor/artwork";
import type { ListingDetail } from "../types";

/** The design in one line; the full picker opens under it. */
export function DesignChip({
  detail,
  open,
  children,
}: {
  detail: ListingDetail;
  open: boolean;
  children: ReactNode;
}) {
  const [shown, setShown] = useState(false);
  const ref = representative(detail.design);
  if (shown || open) return children;
  const custom = detail.kind === "custom";
  return (
    <button type="button" className="px-designchip" onClick={() => setShown(true)}>
      {ref && !custom && <img src={listingDesignThumbnailUrl(refName(ref))} alt="" />}
      <b>{custom ? "Designed per order" : ref ? refName(ref) : "No design yet"}</b>
      <span>{custom ? "" : "One design file"}</span>
      <em>Change</em>
    </button>
  );
}
