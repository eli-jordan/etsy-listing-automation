import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { PauseIcon } from "@phosphor-icons/react/dist/csr/Pause";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { type ReactNode, useState } from "react";
import { Link } from "react-router-dom";
import type { BatchDetail, BatchRow } from "../../api/batches";
import { deleteListing, listingDesignPreviewUrl } from "../../api/listings";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { LayeredImage } from "../../components/LayeredImage";
import { StatusTag } from "../../components/StatusTag";
import { HeadMore } from "../../components/ui/HeadMore";
import { errorMessage } from "../../errors";
import { galleryPicture } from "../../media";
import { GlassDetail, KICKER, PANEL } from "../../phone/GlassDetail";
import { type CardTint, ListCard, ListCards, type SwipeAction } from "../../phone/ListCard";
import type { EtsySectionSummary, ListingSummary } from "../../types";
import { BatchDeployButton, BatchRunStatus } from "../batchDeploy/BatchDeployReviewedButton";
import { deleteDetails, deleteLabel, deleteTitle } from "../listingLifecycle";
import { CARD_NAME, CARD_TEXT, DesignPicture, ListingIssues } from "../listings/ListingCard";
import { OrderStatusTag } from "../orders/OrderStatusTag";
import { addDesignsPath } from "./batchIndex";
import { KindCounts, ProgressBar } from "./BatchProgress";
import { ReviewLink } from "./ReviewLink";
import {
  counter,
  editorUrl,
  flaggedUrl,
  isOpen,
  isRetryable,
  type Kind,
  rowThumbnail,
  waitsForReview,
} from "./rowKinds";
import { Count } from "./ui";

type Control = "cancel" | "resume" | "retry";

/** Each card's place in the collage, by how many there are: the batch's first listing in
 * front and the next two tilted behind it, sized by the hero's height. */
const FAN: Record<number, string[]> = {
  1: ["h-[88%] -rotate-2"],
  2: ["h-[76%] -rotate-6 -mr-6 translate-y-2", "z-10 h-[76%] rotate-4 -ml-6 -translate-y-2"],
  3: [
    "h-[66%] -rotate-8 -mr-16 translate-y-3",
    "z-10 h-[90%]",
    "h-[66%] rotate-8 -ml-16 translate-y-3",
  ],
};

function leadPictureSrc(row: BatchRow): string | null {
  const lead = row.lead_picture;
  if (lead === null) return null;
  const { entry, versions } = lead;
  const picture_versions =
    versions && typeof entry !== "string" && entry.id !== undefined ? { [entry.id]: versions } : {};
  return galleryPicture({ name: row.name, picture_versions }, entry, { size: "tile" });
}

/** A listing's first gallery image (its lead mockup), fetched directly from the batch row's
 * `lead_picture` at `tile` size with high priority. Falls back to the design preview only when
 * the listing genuinely has no gallery image. */
function MosaicPhoto({ row }: { row: BatchRow }) {
  const shape = "size-full rounded-[12px]";
  const src = leadPictureSrc(row);
  if (src !== null) {
    return (
      <LayeredImage
        className={`${shape} object-cover`}
        src={src}
        loading="eager"
        fetchPriority="high"
        decoding="async"
      />
    );
  }
  return (
    <img
      className={`${shape} object-contain`}
      src={listingDesignPreviewUrl(row.design, row.design_version)}
      alt=""
      loading="eager"
      decoding="async"
    />
  );
}

/** Up to three of the batch's listings by their lead mockups, fanned out on the page's own
 * ground under the pinned Back and ⋯. */
function Mosaic({ rows }: { rows: BatchRow[] }) {
  const open = rows.filter(isOpen).slice(0, 3);
  if (open.length === 0) return null;
  const fanned = open.length === 3 ? [open[1], open[0], open[2]] : open;
  const places = FAN[open.length] ?? [];
  return (
    <div className="flex h-full min-h-0 items-center justify-center px-4 pt-[calc(64px+env(safe-area-inset-top,0px))] pb-11">
      {fanned.map((row, index) =>
        row ? (
          <div
            key={row.id}
            className={`relative aspect-square flex-none rounded-[16px] bg-white p-[5px] shadow-[0_10px_28px_rgb(32_30_29/18%),0_1px_3px_rgb(32_30_29/12%)] ${places[index] ?? ""}`}
          >
            <MosaicPhoto row={row} />
          </div>
        ) : null,
      )}
    </div>
  );
}

function BatchLinks({
  batch,
  kinds,
  onControl,
  onDeleteRecord,
}: {
  batch: BatchDetail;
  kinds: Kind[];
  onControl: (action: Control) => void;
  onDeleteRecord: () => void;
}) {
  const count = counter(kinds);
  const busy = count("drafting") + count("queued") > 0;
  return (
    <>
      <Link className="btn-quiet action-link" to={addDesignsPath(batch.id, batch.pending_add)}>
        <PlusIcon aria-hidden="true" /> Add designs
      </Link>
      {busy && (
        <button type="button" className="btn-quiet action-link" onClick={() => onControl("cancel")}>
          <PauseIcon aria-hidden="true" /> Cancel batch
        </button>
      )}
      {!busy && count("stopped") > 0 && (
        <button type="button" className="btn-quiet action-link" onClick={() => onControl("resume")}>
          <PlayIcon aria-hidden="true" /> Resume
        </button>
      )}
      <button
        type="button"
        className="btn-quiet action-link text-danger-700!"
        onClick={onDeleteRecord}
      >
        <TrashIcon aria-hidden="true" /> Delete batch record
      </button>
    </>
  );
}

const MIXED = " mixed";

/** One shop section for the whole batch: picking one moves every listing it made there.
 * "Mixed" while they sit in different sections; plain text when Etsy can't list them. */
function BatchSection({
  listings,
  sections,
  onSection,
}: {
  listings: (ListingSummary | undefined)[];
  sections: EtsySectionSummary[] | null;
  onSection: (section: string | null) => void;
}) {
  const current = [...new Set(listings.map((listing) => listing?.section ?? ""))];
  const value = current.length === 1 ? (current[0] ?? "") : MIXED;
  const titles = sections?.map((section) => section.title) ?? [];
  const extra = current.filter((title) => title && !titles.includes(title));
  return (
    <div className={`${PANEL} flex-row! items-center gap-3`}>
      <span className={`${KICKER} flex-none`}>Shop section</span>
      {sections === null ? (
        <span className="min-w-0 flex-1">{value === MIXED ? "Mixed" : value || "—"}</span>
      ) : (
        <select
          className="input min-w-0 flex-1"
          aria-label="Shop section for every listing in this batch"
          value={value}
          disabled={listings.length === 0}
          onChange={(event) => onSection(event.target.value || null)}
        >
          {value === MIXED && (
            <option value={MIXED} disabled>
              Mixed
            </option>
          )}
          <option value="">No section</option>
          {[...extra, ...titles].map((title) => (
            <option key={title} value={title}>
              {title}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

const failed = (row: BatchRow) => row.creation === "failed" || row.ai === "failed";

/** The header's tint, as an order card's: warning when it failed or has errors, accent while
 * it waits for review, plain otherwise. */
function tintOf(row: BatchRow, listing: ListingSummary | undefined): CardTint {
  if (row.deleted) return "quiet";
  if (failed(row) || (listing?.issue_counts.block ?? 0) > 0) return "warn";
  return row.reviewable && !row.reviewed ? "needs" : "quiet";
}

function ReviewPill({ batch, row }: { batch: string; row: BatchRow }) {
  if (row.deleted || !row.reviewable)
    return failed(row) && !row.deleted ? (
      <OrderStatusTag tone="warn" label="Retry" className="flex-none" />
    ) : null;
  if (row.flagged)
    // Over the card's own link, and as high as a finger needs.
    return (
      <Link
        to={flaggedUrl(batch, row)}
        className="relative z-[2] flex-none no-underline after:absolute after:-inset-x-[8px] after:-inset-y-[12px] after:content-['']"
      >
        <OrderStatusTag tone="warn" label="Flagged" />
      </Link>
    );
  return row.reviewed ? (
    <OrderStatusTag tone="ok" label="Approved" className="flex-none" />
  ) : (
    <OrderStatusTag tone="accent" label="Needs review" className="flex-none" />
  );
}

/** What the seller does next with the row. */
function nextLine(row: BatchRow): string {
  if (row.deleted) return "The listing was deleted.";
  if (failed(row)) return "Retry to draft it again.";
  if (row.ai === "queued") return "Waiting its turn to draft.";
  if (!row.reviewable) return "Its brief is being written.";
  if (row.reviewed) return row.deployable ? "Ready to deploy." : "Approved; nothing new to deploy.";
  return "Review its title, tags and lead.";
}

type RowHandlers = {
  onReview: (row: string, next: boolean) => void;
  onRetry: (row: string) => void;
  onDelete: (row: BatchRow) => void;
};

function rowActions(row: BatchRow, handlers: RowHandlers): SwipeAction[] {
  const actions: SwipeAction[] = [];
  if (row.reviewable && row.reviewed)
    actions.push({
      label: "Take back",
      icon: <ArrowCounterClockwiseIcon weight="bold" />,
      tone: "undo",
      onPress: () => handlers.onReview(row.id, false),
    });
  if (row.reviewable && !row.reviewed)
    actions.push({
      label: "Approve",
      icon: <CheckIcon weight="bold" />,
      tone: "ok",
      onPress: () => handlers.onReview(row.id, true),
    });
  if (isOpen(row))
    actions.push({
      label: "Delete",
      icon: <TrashIcon weight="fill" />,
      tone: "bad",
      onPress: () => handlers.onDelete(row),
    });
  return actions;
}

/** One listing of the batch: its name and whether it's approved, then its design (a tap opens
 * its images) beside its status, what's next and its problems. Swiped, Approve (or Take back)
 * and Delete. */
function BatchCard({
  batch,
  row,
  listing,
  retryable,
  eager,
  handlers,
}: {
  batch: string;
  row: BatchRow;
  listing: ListingSummary | undefined;
  retryable: boolean;
  eager: boolean;
  handlers: RowHandlers;
}) {
  const open = isOpen(row);
  return (
    <ListCard
      title={
        <span className={`${CARD_NAME} ${row.deleted ? "line-through" : ""}`}>{row.name}</span>
      }
      aside={<ReviewPill batch={batch} row={row} />}
      tint={tintOf(row, listing)}
      muted={!open}
      {...(open ? { open: editorUrl(batch, row) } : {})}
      actions={rowActions(row, handlers)}
    >
      <DesignPicture
        src={rowThumbnail(batch, row)}
        backdrop={row.design_backdrop ?? listing?.design_backdrop ?? null}
        name={open ? row.name : null}
        large
        eager={eager}
      />
      <div className={CARD_TEXT}>
        {listing && <StatusTag status={listing.status} />}
        <span className="text-md">{nextLine(row)}</span>
        {listing && <ListingIssues listing={listing} />}
        {retryable && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => handlers.onRetry(row.id)}
          >
            Retry
          </button>
        )}
      </div>
    </ListCard>
  );
}

function DeleteListing({
  row,
  listing,
  onDone,
  onError,
}: {
  row: BatchRow;
  listing: ListingSummary | undefined;
  onDone: (deleted: boolean) => void;
  onError: (message: string) => void;
}) {
  const remote = listing ?? {};
  function confirm() {
    deleteListing(row.name)
      .then(() => onDone(true))
      .catch((failure: unknown) => {
        onError(errorMessage(failure, `Couldn't delete ${row.name}.`));
        onDone(false);
      });
  }
  return (
    <ConfirmDialog
      title={deleteTitle({ ...remote, name: row.name })}
      confirmLabel={deleteLabel(remote)}
      danger
      details={deleteDetails(remote)}
      onConfirm={confirm}
      onCancel={() => onDone(false)}
    />
  );
}

type BatchGlassProps = {
  batch: BatchDetail;
  kinds: Kind[];
  title: ReactNode;
  pendingAdd: ReactNode;
  error: string;
  onError: (message: string) => void;
  listingOf: (row: BatchRow) => ListingSummary | undefined;
  sections: EtsySectionSummary[] | null;
  onSection: (section: string | null) => void;
  onControl: (action: Control) => void;
  onDeleteRecord: () => void;
  onReview: (row: string, next: boolean) => void;
  onRetry: (row: string) => void;
  /** After a listing is deleted: the batch and its listings read again. */
  onDeleted: () => void;
};

/** A batch on a phone: its designs as a mosaic, then a sheet with its name and Deploy, its
 * progress, one shop section for every listing, and a card per listing. ⋯ holds Add designs,
 * Cancel or Resume and Delete batch record. */
export function BatchGlass(props: BatchGlassProps) {
  const { batch, kinds, listingOf } = props;
  const [deleting, setDeleting] = useState<BatchRow | null>(null);
  const count = counter(kinds);
  const listings = batch.rows.filter(isOpen);
  const handlers: RowHandlers = {
    onReview: props.onReview,
    onRetry: props.onRetry,
    onDelete: setDeleting,
  };
  return (
    <GlassDetail hero={<Mosaic rows={batch.rows} />}>
      <HeadMore title={batch.label}>
        <BatchLinks
          batch={batch}
          kinds={kinds}
          onControl={props.onControl}
          onDeleteRecord={props.onDeleteRecord}
        />
      </HeadMore>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className={KICKER}>Batch</div>
          {props.title}
        </div>
        <div className="flex-none pt-[18px]">
          <BatchDeployButton
            batchId={batch.id}
            deployable={batch.rows.filter((row) => row.deployable).length}
            onError={props.onError}
            compact
            isNext={!batch.rows.some(waitsForReview)}
          />
        </div>
      </div>
      <ReviewLink batch={batch.id} rows={batch.rows} />
      {props.error && (
        <p className="app__status m-0" role="alert">
          {props.error}
        </p>
      )}
      {props.pendingAdd}
      <div className={PANEL}>
        <ProgressBar kinds={kinds} />
        <div className="bc-counts flex flex-wrap gap-x-4 gap-y-2">
          <KindCounts kinds={kinds} />
          <Count>
            <strong>
              {listings.filter((row) => row.reviewed).length} of {listings.length}
            </strong>{" "}
            approved
          </Count>
        </div>
        {count("retry") > 0 && (
          <button
            type="button"
            className="btn btn-secondary self-start"
            onClick={() => props.onControl("retry")}
          >
            <ArrowClockwiseIcon aria-hidden="true" /> Retry {count("retry")} failed
          </button>
        )}
      </div>
      <BatchSection
        listings={listings.map(listingOf)}
        sections={props.sections}
        onSection={props.onSection}
      />
      <BatchRunStatus batchId={batch.id} className="w-full" />
      <ListCards label="Listings in this batch">
        {batch.rows.map((row, index) => (
          <BatchCard
            key={row.id}
            batch={batch.id}
            row={row}
            listing={listingOf(row)}
            retryable={isRetryable(kinds[index])}
            eager={index < 12}
            handlers={handlers}
          />
        ))}
      </ListCards>
      {deleting && (
        <DeleteListing
          row={deleting}
          listing={listingOf(deleting)}
          onError={props.onError}
          onDone={(deleted) => {
            setDeleting(null);
            if (deleted) props.onDeleted();
          }}
        />
      )}
    </GlassDetail>
  );
}
