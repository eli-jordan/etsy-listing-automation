/* eslint-disable react-refresh/only-export-components -- throwaway prototype, never merged */
import { ArchiveIcon } from "@phosphor-icons/react/dist/csr/Archive";
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { ArrowUUpLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowUUpLeft";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { PaintBrushIcon } from "@phosphor-icons/react/dist/csr/PaintBrush";
import { StorefrontIcon } from "@phosphor-icons/react/dist/csr/Storefront";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { TShirtIcon } from "@phosphor-icons/react/dist/csr/TShirt";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { WarningOctagonIcon } from "@phosphor-icons/react/dist/csr/WarningOctagon";
import { type ReactNode, useState } from "react";
import { getListing, listingDesignThumbnailUrl } from "../../api/listings";
import { Lightbox } from "../../components/Lightbox";
import { etsyListingUrl, printifyProductUrl } from "../../components/openOn";
import { StatusTag } from "../../components/StatusTag";
import { galleryPicture, mediaKind, mediaLabel } from "../../media";
import { ListCard, type SwipeAction } from "../../phone/ListCard";
import { plural } from "../../plural";
import { useData } from "../../shell/query";
import type { ListingDetail, ListingSummary, MediaEntry } from "../../types";
import { deleteLabel, GESTURE_LABELS, type Gesture } from "../listingLifecycle";
import { OrdersLink } from "./customListings";
import type { OrderCount } from "./listingKinds";

/** A listing's detail, read once for every card part that needs it. */
function useListingDetail(name: string, enabled: boolean, version: string) {
  return useData({
    queryKey: ["listing-card", name, version],
    queryFn: () => getListing(name),
    enabled,
  }).data;
}

function slide(detail: ListingDetail, entry: MediaEntry, index: number) {
  return {
    id: `${mediaLabel(entry)}-${index}`,
    label: mediaLabel(entry),
    url: galleryPicture(detail, entry),
    fullUrl: galleryPicture(detail, entry, { size: "full" }),
  };
}

function Slideshow({ name, onClose }: { name: string; onClose: () => void }) {
  const detail = useListingDetail(name, true, "");
  const [index, setIndex] = useState(0);
  const [actual, setActual] = useState(false);
  if (!detail) return null;
  const items = detail.media
    .filter((entry) => mediaKind(entry) === "image")
    .map((entry, at) => slide(detail, entry, at));
  if (items.length === 0) return null;
  return (
    <Lightbox
      items={items}
      index={index}
      actualSize={actual}
      onActualSizeChange={setActual}
      onIndexChange={setIndex}
      onClose={onClose}
    />
  );
}

/** A listing's design on the backdrop it reads against (dark designs on light); with `name`, a
 * tap opens the listing's images. */
export function DesignPicture({
  src,
  backdrop,
  name,
  large = false,
  eager = false,
}: {
  /** The design's thumbnail; none, an empty backdrop. */
  src: string | null;
  backdrop: ListingSummary["design_backdrop"];
  name: string | null;
  /** A batch card's 104px picture instead of a list card's 52px one. */
  large?: boolean;
  /** Above-the-fold cards decode synchronously from cache to avoid a blank first frame. */
  eager?: boolean;
}) {
  const [showing, setShowing] = useState(false);
  const face = (
    <span
      className={`grid flex-none place-items-center overflow-hidden ${large ? "size-[104px] rounded-[18px] p-[6px]" : "size-[52px] rounded-[10px] p-[3px]"} ${backdrop === "light" ? "bg-[#f1ede6] [box-shadow:inset_0_0_0_1px_var(--color-divider)]" : "bg-[#2a2a2c]"}`}
    >
      {src !== null && (
        <img
          src={src}
          alt=""
          loading={eager ? "eager" : "lazy"}
          decoding={eager ? "sync" : "async"}
          draggable={false}
          className="max-h-full max-w-full object-contain"
        />
      )}
    </span>
  );
  if (name === null) return face;
  return (
    <>
      <button
        type="button"
        className="flex-none cursor-zoom-in self-start rounded-[10px] p-0 [border:0] [background:transparent] active:[transform:scale(0.97)]"
        aria-label={`View images of ${name}`}
        onClick={() => setShowing(true)}
      >
        {face}
      </button>
      {showing && <Slideshow name={name} onClose={() => setShowing(false)} />}
    </>
  );
}

type Issue = ListingDetail["issues"][number];

const ISSUE = "flex items-start gap-[6px] rounded-[8px] px-2 py-[6px] text-sm leading-[1.35]";
const SEVERITY = {
  block: "bg-[color-mix(in_srgb,var(--color-danger)_12%,var(--color-surface))] text-danger-700",
  warn: "bg-[color-mix(in_srgb,var(--color-warning)_18%,var(--color-surface))] text-warning-ink",
};

function IssueIcon({ block }: { block: boolean }) {
  return block ? (
    <WarningOctagonIcon weight="fill" aria-label="Error" className="mt-px size-[16px] flex-none" />
  ) : (
    <WarningIcon weight="fill" aria-label="Warning" className="mt-px size-[16px] flex-none" />
  );
}

function IssueLine({ issue, clamp }: { issue: Issue; clamp: boolean }) {
  const block = issue.severity === "block";
  return (
    <li className={`${ISSUE} ${SEVERITY[block ? "block" : "warn"]}`}>
      <IssueIcon block={block} />
      <span className={`[overflow-wrap:anywhere] ${clamp ? "line-clamp-3" : ""}`}>
        <strong>{issue.where}</strong> {issue.message}
      </span>
    </li>
  );
}

const ISSUES = "m-0 flex list-none flex-col gap-[6px] self-stretch p-0";

/** The listing's errors and warnings as the editor words them: one in full, more as a count
 * that opens to them. */
export function ListingIssues({ listing }: { listing: ListingSummary }) {
  const { block, warn } = listing.issue_counts;
  const [open, setOpen] = useState(false);
  const detail = useListingDetail(listing.name, block + warn > 0, `${block}/${warn}`);
  if (block + warn === 0) return null;
  const issues = (detail?.issues ?? []).filter(
    (issue) => issue.severity === "block" || issue.severity === "warn",
  );
  const only = issues.length === 1 ? issues[0] : undefined;
  if (only)
    return (
      <ul className={ISSUES} aria-label="Problems with this listing">
        <IssueLine issue={only} clamp />
      </ul>
    );
  const words = [block > 0 && plural(block, "error"), warn > 0 && plural(warn, "warning")];
  return (
    <div className={ISSUES}>
      <button
        type="button"
        className={`${ISSUE} ${SEVERITY[block > 0 ? "block" : "warn"]} w-full cursor-pointer text-left font-semibold [border:0] [font-family:inherit]`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <IssueIcon block={block > 0} />
        <span className="flex-1">{words.filter(Boolean).join(" · ")}</span>
        <CaretDownIcon
          weight="bold"
          aria-hidden="true"
          className={`size-[16px] motion-safe:transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <ul className={ISSUES} aria-label="Problems with this listing">
          {issues.map((issue) => (
            <IssueLine key={`${issue.where}${issue.message}`} issue={issue} clamp={false} />
          ))}
        </ul>
      )}
    </div>
  );
}

const GESTURE_LOOKS: Record<
  Exclude<Gesture, "delete">,
  [string, ReactNode, SwipeAction["tone"]]
> = {
  retire: ["Retire", <ArchiveIcon key="i" weight="bold" />, "plain"],
  "un-retire": ["Un-retire", <ArrowCounterClockwiseIcon key="i" weight="bold" />, "plain"],
  renew: ["Renew", <ArrowsClockwiseIcon key="i" weight="bold" />, "ok"],
  cancel: ["Undo", <ArrowUUpLeftIcon key="i" weight="bold" />, "undo"],
};

function gestureAction(row: ListingSummary, gesture: Gesture, onPress: () => void): SwipeAction {
  if (gesture === "delete") {
    const label = deleteLabel(row);
    const short = label === "Delete" ? "Delete" : "Mark delete";
    return { label, short, icon: <TrashIcon weight="fill" />, tone: "bad", onPress };
  }
  const [short, icon, tone] = GESTURE_LOOKS[gesture];
  const label = gesture === "cancel" ? "Undo mark for delete" : GESTURE_LABELS[gesture];
  return { label, short, icon, tone, onPress };
}

/** What the listing page's ⋯ offers, as round swipe actions: Etsy, Printify, then its
 * lifecycle gestures, delete (or mark for deletion) last as the red bin. */
export function listingActions(
  row: ListingSummary,
  onGesture: (row: ListingSummary, gesture: Gesture) => void,
): SwipeAction[] {
  const actions: SwipeAction[] = [];
  if (row.etsy_listing_id != null)
    actions.push({
      label: "Open in Etsy",
      short: "Etsy",
      icon: <StorefrontIcon weight="bold" />,
      tone: "link",
      href: etsyListingUrl(row.etsy_listing_id),
    });
  if (row.printify_product_id != null)
    actions.push({
      label: "Open in Printify",
      short: "Printify",
      icon: <TShirtIcon weight="bold" />,
      tone: "link",
      href: printifyProductUrl(row.printify_product_id),
    });
  for (const gesture of row.gestures ?? [])
    actions.push(gestureAction(row, gesture, () => onGesture(row, gesture)));
  return actions;
}

/** Custom or stock, as the order card's corner badge icons. */
function KindChip({ custom }: { custom: boolean }) {
  const label = custom ? "Custom" : "Stock";
  return (
    <span
      className={`grid size-[28px] flex-none place-items-center rounded-[50%] text-[15px] ${custom ? "bg-[color-mix(in_srgb,var(--color-accent-2)_25%,var(--color-bg))] text-accent-2-800" : "bg-surface text-text [box-shadow:inset_0_0_0_1px_var(--color-divider)]"}`}
      title={label}
      role="img"
      aria-label={label}
    >
      {custom ? <PaintBrushIcon weight="bold" /> : <TShirtIcon weight="bold" />}
    </span>
  );
}

/** The text column beside a card's picture. */
export const CARD_TEXT = "flex min-w-0 flex-1 flex-col [align-items:start] gap-[6px] pt-[2px]";

export const CARD_NAME =
  "line-clamp-2 text-base leading-[1.3] font-semibold [overflow-wrap:anywhere]";

/** A listing on a phone: its name and custom-or-stock, then its design (a tap opens its
 * images) beside its status, garment, problems and a custom listing's open orders. */
export function ListingCard({
  row,
  count,
  onGesture,
  eager = false,
}: {
  row: ListingSummary;
  count: OrderCount | undefined;
  onGesture: (row: ListingSummary, gesture: Gesture) => void;
  eager?: boolean;
}) {
  return (
    <ListCard
      title={<span className={CARD_NAME}>{row.name}</span>}
      aside={<KindChip custom={row.kind === "custom"} />}
      tint={row.issue_counts.block > 0 ? "warn" : "quiet"}
      open={`/listings/${encodeURIComponent(row.name)}`}
      actions={listingActions(row, onGesture)}
    >
      <DesignPicture
        src={row.design === null ? null : listingDesignThumbnailUrl(row.design, row.design_version)}
        backdrop={row.design_backdrop}
        name={row.name}
        eager={eager}
      />
      <div className={CARD_TEXT}>
        <StatusTag status={row.status} />
        <span className="text-md">{row.garment_profile}</span>
        <ListingIssues listing={row} />
        {count !== undefined && count.open > 0 && (
          <OrdersLink listing={row.name} count={count} className="min-h-[36px] px-0" />
        )}
      </div>
    </ListCard>
  );
}
