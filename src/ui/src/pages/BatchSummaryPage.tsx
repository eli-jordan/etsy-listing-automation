import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { PageHead } from "../components/ui/PageHead";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { FlagIcon } from "@phosphor-icons/react/dist/csr/Flag";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  batchPath,
  batchQuery,
  controlBatch,
  rowPath,
  type BatchDetail,
  type BatchRow,
} from "../api/batches";
import { client, dataOf } from "../api/client";
import { patchListing } from "../api/listings";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { ListingHover } from "../components/ListingHover";
import { StatusTag } from "../components/StatusTag";
import type { EtsySectionSummary, EtsySectionsResponse, ListingSummary } from "../types";

import { etsySectionsQuery, listingsQuery } from "../api/queries";
import { EditableName } from "../components/EditableName";
import { loadFailure, queryClient, showAnswer, useData } from "../shell/query";
import { prefetchPage } from "../shell/pagePrefetch";
import { useIsPhone } from "../phone/usePhone";
import { BackLink } from "../components/ui/PageHead";
import { BatchGlass } from "./batches/BatchGlass";
import { KindCounts, ProgressBar } from "./batches/BatchProgress";
import {
  counter,
  drafting,
  editorUrl,
  isOpen,
  isRetryable,
  kindOf,
  rowThumbnail,
} from "./batches/rowKinds";
import { BatchDeployButton, BatchRunStatus } from "./batchDeploy/BatchDeployReviewedButton";
import { reviewUrl } from "./editor/wayBack";
import { addDesignsPath } from "./batches/batchIndex";
import { Chip } from "../components/ui/Chip";
import { Pill } from "../components/ui/Pill";
import { CELL, COUNTS, Count, END, ICON, MUTED_ROW, ROW } from "./batches/ui";
import { usePageUsable } from "../telemetry/usable";

export const POLL_MS = 2000;

/** The Listings table's status for the row's listing; a row with no listing has none. */
function StatusCell({ listing }: { listing: ListingSummary | undefined }) {
  return listing ? <StatusTag status={listing.status} /> : <span className="text-ink-soft">—</span>;
}

/** The listing's shop section, changed in place; plain text when Etsy can't list the sections. */
function SectionCell({
  listing,
  sections,
  onChange,
}: {
  listing: ListingSummary | undefined;
  sections: EtsySectionSummary[] | null;
  onChange: (section: string | null) => void;
}) {
  if (!listing) return <span className="text-ink-soft">—</span>;
  const current = listing.section ?? "";
  if (sections === null) {
    return current ? <span>{current}</span> : <span className="text-ink-soft">—</span>;
  }
  const titles = sections.map((section) => section.title);
  return (
    <select
      className="input"
      aria-label={`Shop section for ${listing.name}`}
      value={current}
      onChange={(event) => onChange(event.target.value || null)}
    >
      <option value="">No section</option>
      {current && !titles.includes(current) && <option value={current}>{current}</option>}
      {titles.map((title) => (
        <option key={title} value={title}>
          {title}
        </option>
      ))}
    </select>
  );
}

const DELETE_DETAILS =
  "Deleting the batch record keeps every listing, design, brief and proposal it made. Its queued and running AI work is cancelled first, and its review flags go with the record.";

/** Opens the review, whose code is on its way by the time of the press. */
function ReviewLink({ batch, left }: { batch: string; left: number }) {
  const load = () => prefetchPage("/batches/:id/review");
  return (
    <Link
      className={`btn ${left > 0 ? "btn-primary" : "btn-secondary"}`}
      to={reviewUrl(batch)}
      onPointerEnter={load}
      onFocus={load}
    >
      Review{left > 0 && ` ${left} ${left === 1 ? "listing" : "listings"}`}
    </Link>
  );
}

function ReviewedCell({
  batch,
  row,
  onReview,
}: {
  batch: string;
  row: BatchRow;
  onReview: (next: boolean) => void;
}) {
  if (!row.reviewable) return <span className="text-ink-soft">—</span>;
  return (
    <span className="flex items-center gap-2 whitespace-nowrap max-[900px]:flex-wrap">
      <Chip
        on={row.reviewed}
        title={row.reviewed ? "Mark needs review" : "Mark reviewed"}
        onClick={() => onReview(!row.reviewed)}
      >
        {row.reviewed && <CheckIcon size={12} weight="bold" aria-hidden="true" />}
        {row.reviewed ? "Reviewed" : "Mark reviewed"}
      </Chip>
      {row.flagged && (
        <Link to={`${reviewUrl(batch)}/${row.id}?flagged=1`} className="no-underline">
          <Pill tone="warn">
            <FlagIcon size={12} weight="fill" aria-hidden="true" />
            Flagged
          </Pill>
        </Link>
      )}
    </span>
  );
}

const NO_SUMMARIES = new Map<string, ListingSummary>();

/** Every listing's summary by name, sharing the app's `listingsQuery` cache. */
function useListingSummaries(
  names: string[],
): [Map<string, ListingSummary>, (name: string, section: string | null) => void, () => void] {
  const { data: summaries = NO_SUMMARIES } = useData({
    ...listingsQuery,
    enabled: names.length > 0,
    select: (all) => new Map(all.map((summary) => [summary.name, summary])),
  });
  const setSection = (name: string, section: string | null) =>
    queryClient.setQueryData<ListingSummary[]>(listingsQuery.queryKey, (current) =>
      current?.map((listing) => (listing.name === name ? { ...listing, section } : listing)),
    );
  const reload = () => void queryClient.invalidateQueries({ queryKey: listingsQuery.queryKey });
  return [summaries, setSection, reload];
}

const availableSections = (result: EtsySectionsResponse) =>
  result.available ? result.sections : null;

/** The shop's sections, or `null` when Etsy can't supply them. */
function useEtsySections(): EtsySectionSummary[] | null {
  return useData({ ...etsySectionsQuery, select: availableSections }).data ?? null;
}

function AddDesignsLink({ batch }: { batch: BatchDetail }) {
  return (
    <Link className="btn btn-secondary" to={addDesignsPath(batch.id, batch.pending_add)}>
      + Add designs
    </Link>
  );
}

function PendingAdd({ batch }: { batch: BatchDetail }) {
  if (!batch.pending_add) return null;
  return (
    <p className="text-sm" style={{ margin: "0 0 var(--space-3)" }}>
      <strong>Add designs in progress</strong> ·{" "}
      <Link className="btn-link" to={addDesignsPath(batch.id, batch.pending_add)}>
        Continue
      </Link>
    </p>
  );
}

export function BatchSummaryPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const query = batchQuery(id);
  // While a listing drafts, its row follows along.
  const read = useData({
    ...query,
    refetchInterval: (polled) => drafting(polled.state.data) && POLL_MS,
  });
  const batch = read.data ?? null;
  usePageUsable(batch !== null);
  const setBatch = (next: BatchDetail) => showAnswer(query.queryKey, next);
  const [actionError, setError] = useState("");
  const error = actionError || loadFailure(read);
  const [deleting, setDeleting] = useState(false);
  const isPhone = useIsPhone();

  const rows = batch?.rows ?? [];
  const kinds = rows.map(kindOf);
  const count = counter(kinds);
  const busy = count("drafting") + count("queued") > 0;
  const listings = rows.filter(isOpen);
  const reviewed = listings.filter((row) => row.reviewed).length;
  const reviewable = rows.filter((row) => row.reviewable);
  const left = reviewable.filter((row) => !row.reviewed).length;
  const [summaries, setSection, reloadSummaries] = useListingSummaries(
    listings.map((row) => row.name),
  );
  const sections = useEtsySections();
  const listingOf = (row: BatchRow) => (isOpen(row) ? summaries.get(row.name) : undefined);

  function act(request: Promise<BatchDetail>) {
    request
      .then((next) => {
        setError("");
        setBatch(next);
      })
      .catch((exc: Error) => setError(exc.message));
  }
  const review = (row: string, reviewed: boolean) =>
    act(
      dataOf(
        client.PUT("/api/batches/{batch_id}/rows/{row}/reviewed", {
          ...rowPath(id, row),
          body: { reviewed },
        }),
      ),
    );
  const retry = (row: string) =>
    act(dataOf(client.POST("/api/batches/{batch_id}/rows/{row}/retry", rowPath(id, row))));

  function changeSection(name: string, section: string | null) {
    patchListing(name, { etsy: { section } })
      .then((fresh) => {
        const refused = Object.values(fresh.field_errors ?? {})[0];
        if (refused) throw new Error(refused);
        setError("");
        setSection(name, fresh.etsy.section ?? null);
      })
      .catch((exc: Error) => setError(`Couldn't change ${name}'s section: ${exc.message}`));
  }

  /** Every listing the batch made into one section (the batch's own write, which leaves a
   * listing that refuses as it was and says which). */
  function changeBatchSection(section: string | null) {
    dataOf(client.PUT("/api/batches/{batch_id}/section", { ...batchPath(id), body: { section } }))
      .then(() => setError(""))
      .catch((exc: Error) => setError(exc.message))
      .finally(reloadSummaries);
  }

  function deleteRecord() {
    setDeleting(false);
    client
      .DELETE("/api/batches/{batch_id}", batchPath(id))
      .then(() => navigate("/batches"))
      .catch((exc: Error) => setError(exc.message));
  }

  const needRetry = count("retry");

  function rename(label: string) {
    if (!batch || !label.trim() || label === batch.label) return;
    act(dataOf(client.PATCH("/api/batches/{batch_id}", { ...batchPath(id), body: { label } })));
  }

  const confirmDelete = deleting && (
    <ConfirmDialog
      title={`Delete the record of ${batch?.label ?? "this batch"}?`}
      confirmLabel="Delete record"
      danger
      details={DELETE_DETAILS}
      onConfirm={deleteRecord}
      onCancel={() => setDeleting(false)}
    />
  );

  if (isPhone && batch)
    return (
      <>
        <BackLink crumb={{ label: "Batches", to: "/batches" }} pinned />
        <BatchGlass
          batch={batch}
          kinds={kinds}
          title={
            <EditableName
              value={batch.label}
              onCommit={rename}
              label="Batch label"
              placeholder="Name this batch…"
              titleClassName="my-[2px] font-heading text-[26px] leading-[1.15] [overflow-wrap:anywhere]"
            />
          }
          pendingAdd={<PendingAdd batch={batch} />}
          error={error}
          onError={setError}
          listingOf={listingOf}
          sections={sections}
          onSection={changeBatchSection}
          onControl={(action) => act(controlBatch(id, action))}
          onDeleteRecord={() => setDeleting(true)}
          onReview={review}
          onRetry={retry}
          onDeleted={() => {
            void read.refetch();
            reloadSummaries();
          }}
        />
        {confirmDelete}
      </>
    );

  return (
    <>
      <PageHead
        crumbs={[{ label: "Batches", to: "/batches" }]}
        title={
          batch ? (
            <EditableName
              value={batch.label}
              onCommit={rename}
              label="Batch label"
              placeholder="Name this batch…"
            />
          ) : (
            "Batch"
          )
        }
        actions={
          <>
            {batch && <AddDesignsLink batch={batch} />}
            {busy ? (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => act(controlBatch(id, "cancel"))}
              >
                Cancel batch
              </button>
            ) : (
              count("stopped") > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => act(controlBatch(id, "resume"))}
                >
                  Resume
                </button>
              )
            )}
          </>
        }
      />

      {error && (
        <p className="app__status" role="alert">
          {error}
        </p>
      )}

      {batch && (
        <>
          <PendingAdd batch={batch} />
          <div className="mb-3">
            <ProgressBar kinds={kinds} />
          </div>

          <div className={COUNTS}>
            <KindCounts kinds={kinds} />
            <span className="ml-auto flex flex-wrap items-center justify-end gap-x-4 gap-y-1">
              <Count>
                <strong>
                  {reviewed} of {listings.length}
                </strong>{" "}
                reviewed
              </Count>
              <BatchRunStatus batchId={id} />
              {reviewable.length > 0 && <ReviewLink batch={id} left={left} />}
              <BatchDeployButton
                isNext={left === 0}
                batchId={id}
                deployable={rows.filter((row) => row.deployable).length}
                onError={setError}
              />
              {needRetry > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => act(controlBatch(id, "retry"))}
                >
                  <ArrowClockwiseIcon className={`${ICON} align-[-3px] mr-[6px]`} />
                  Retry {needRetry} failed
                </button>
              )}
            </span>
          </div>

          <table className="listings bc-table">
            <thead>
              <tr>
                <th style={{ width: "22%" }}>Listing</th>
                <th>Status</th>
                <th style={{ width: "20%" }}>Shop section</th>
                <th style={{ width: "22%" }}>Reviewed</th>
                <th className={END}> </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => {
                const open = isOpen(row);
                const retryable = isRetryable(kinds[index]);
                return (
                  <tr key={row.id} className={open ? undefined : MUTED_ROW}>
                    <td>
                      <span className={CELL}>
                        {open ? (
                          <ListingHover
                            listing={summaries.get(row.name) ?? null}
                            design={row.design}
                            designVersion={row.design_version}
                            eager={index < 20}
                          >
                            <Link className="listing-row__link" to={editorUrl(id, row)}>
                              {row.name}
                            </Link>
                          </ListingHover>
                        ) : (
                          <img
                            className="listing-thumb"
                            src={rowThumbnail(id, row)}
                            alt=""
                            loading={index < 20 ? "eager" : "lazy"}
                            decoding={index < 20 ? "sync" : "async"}
                          />
                        )}
                        {!open && (
                          <span
                            className={row.deleted ? "text-ink-soft" : undefined}
                            style={{ fontWeight: 600 }}
                          >
                            {row.deleted ? <s>{row.name}</s> : row.name}
                          </span>
                        )}
                      </span>
                    </td>
                    <td>
                      <StatusCell listing={listingOf(row)} />
                    </td>
                    <td>
                      <SectionCell
                        listing={listingOf(row)}
                        sections={sections}
                        onChange={(section) => changeSection(row.name, section)}
                      />
                    </td>
                    <td>
                      <ReviewedCell
                        batch={id}
                        row={row}
                        onReview={(next) => review(row.id, next)}
                      />
                    </td>
                    <td className={END}>
                      {retryable && (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => retry(row.id)}
                        >
                          Retry
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div className={`${ROW} mt-4 phone:flex-col phone:[align-items:stretch] phone:gap-2`}>
            <span className="text-sm text-ink-soft">
              Deleting the batch record keeps every listing, design and brief it created.
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setDeleting(true)}
            >
              <TrashIcon size={13} aria-hidden="true" />
              Delete batch record
            </button>
          </div>
        </>
      )}

      {confirmDelete}
    </>
  );
}
