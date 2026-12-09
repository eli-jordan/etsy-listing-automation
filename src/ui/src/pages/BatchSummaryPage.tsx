import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  batchPath,
  batchQuery,
  batchRowThumbnailUrl,
  controlBatch,
  rowPath,
  type BatchDetail,
  type BatchRow,
} from "../api/batches";
import { client, dataOf } from "../api/client";
import { listingDesignThumbnailUrl, patchListing } from "../api/listings";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { ListingHover } from "../components/ListingHover";
import { StatusTag } from "../components/StatusTag";
import type { EtsySectionSummary, EtsySectionsResponse, ListingSummary } from "../types";

import { etsySectionsQuery } from "../api/queries";
import { clock, dayMonth } from "../dates";
import { EditableName } from "../components/EditableName";
import { keepWhile, loadFailure, queryClient, showAnswer, useData } from "../shell/query";
import { useIsPhone } from "../phone/usePhone";
import { CARD_HEAD, CARD_LINK, CARDS, card, ROW_NAME } from "./phoneLists/styles";
import { BatchDeployReviewedButton } from "./batchDeploy/BatchDeployReviewedButton";
import { addDesignsPath } from "./batches/batchIndex";
import {
  BUTTON_ICON,
  CELL,
  COUNTS,
  Count,
  END,
  ICON,
  LINK,
  MUTED_ROW,
  QUIET,
  QUIET_ON,
  ROW,
} from "./batches/ui";

export const POLL_MS = 2000;

function createdAt(iso: string): string {
  const created = new Date(iso);
  const today = created.toDateString() === new Date().toDateString();
  const day = today ? "today" : `on ${dayMonth(created)}`;
  return `${day} at ${clock(created)}`;
}

type Kind =
  "drafted" | "drafting" | "queued" | "retry" | "stopped" | "deployed" | "deleted" | "none";

/** A row a deploy cancelled offers its own Retry, though Resume skips it (ADR-0050). */
const isRetryable = (kind: Kind | undefined) => kind === "retry" || kind === "deployed";

function drafting(batch: BatchDetail | undefined): boolean {
  return (batch?.rows ?? []).some((row) => ["drafting", "queued"].includes(kindOf(row)));
}

function kindOf(row: BatchRow): Kind {
  if (row.deleted) return "deleted";
  if (row.creation === "failed") return "retry";
  if (row.creation !== "created") return "none";
  switch (row.ai) {
    case "done":
      return "drafted";
    case "running":
      return "drafting";
    case "queued":
      return "queued";
    case "failed":
      return "retry";
    case "stopped":
    case "cancelled":
      return "stopped";
    case "cancelled_by_deploy":
      return "deployed";
    default:
      return "none";
  }
}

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

function ReviewedCell({ row, onReview }: { row: BatchRow; onReview: (next: boolean) => void }) {
  if (!row.reviewable) return <span className="text-ink-soft">—</span>;
  if (row.reviewed) {
    return (
      <button
        type="button"
        className={QUIET_ON}
        title="Mark needs review"
        onClick={() => onReview(false)}
      >
        <CheckIcon className={BUTTON_ICON} />
        Reviewed
      </button>
    );
  }
  return (
    <button type="button" className={QUIET} onClick={() => onReview(true)}>
      Mark reviewed
    </button>
  );
}

function ReviewedSwitch({ row, onReview }: { row: BatchRow; onReview: (next: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={row.reviewed}
      className="group/switch inline-flex items-center gap-2 min-h-[44px] py-0 pr-2 pl-0 mr-auto [border:0] rounded-none [background:none] [color:inherit] [font-family:inherit] leading-[inherit] text-base font-semibold cursor-pointer [-webkit-tap-highlight-color:transparent] focus-visible:[outline:2px_solid_var(--color-accent)] focus-visible:outline-offset-2"
      onClick={() => onReview(!row.reviewed)}
    >
      <span
        className="relative flex-none w-[46px] h-[28px] rounded-pill bg-ink-22 group-aria-checked/switch:[background:var(--color-accent-2-600,var(--color-accent))]"
        aria-hidden="true"
      >
        <span className="absolute top-[3px] left-[3px] size-[22px] rounded-pill bg-[#fff] [box-shadow:0_1px_3px_rgb(40_30_20/0.3)] group-aria-checked/switch:[transform:translateX(18px)] motion-safe:[transition:transform_0.15s]" />
      </span>
      <span>Reviewed</span>
    </button>
  );
}

const NO_SUMMARIES = new Map<string, ListingSummary>();

/** Every listing's summary by name; none when the read fails. */
const loadSummaries = () =>
  dataOf(client.GET("/api/listings"))
    .then((all) => new Map(all.map((summary) => [summary.name, summary])))
    .catch(() => NO_SUMMARIES);

function useListingSummaries(
  names: string[],
): [Map<string, ListingSummary>, (name: string, section: string | null) => void] {
  const key = [...names].sort().join("\n");
  const queryKey = ["listing-summaries", key];
  const { data: summaries = NO_SUMMARIES } = useData({
    queryKey,
    queryFn: loadSummaries,
    enabled: key !== "",
    placeholderData: keepWhile(["listing-summaries"]),
  });
  const setSection = (name: string, section: string | null) =>
    queryClient.setQueryData(queryKey, (current: Map<string, ListingSummary> = NO_SUMMARIES) => {
      const listing = current.get(name);
      if (!listing) return current;
      return new Map(current).set(name, { ...listing, section });
    });
  return [summaries, setSection];
}

const availableSections = (result: EtsySectionsResponse) =>
  result.available ? result.sections : null;

/** The shop's sections, or `null` when Etsy can't supply them. */
function useEtsySections(): EtsySectionSummary[] | null {
  return useData({ ...etsySectionsQuery, select: availableSections }).data ?? null;
}

function editorUrl(batch: string, row: BatchRow): string {
  return `/listings/${encodeURIComponent(row.name)}?batch=${encodeURIComponent(batch)}`;
}

function PhoneRowCard({
  batch,
  row,
  listing,
  sections,
  retryable,
  onReview,
  onRetry,
  onSection,
}: {
  batch: string;
  row: BatchRow;
  listing: ListingSummary | undefined;
  sections: EtsySectionSummary[] | null;
  onSection: (section: string | null) => void;
  retryable: boolean;
  onReview: (next: boolean) => void;
  onRetry: () => void;
}) {
  const open = row.creation === "created" && !row.deleted;
  const thumb = (
    <img
      className="listing-thumb"
      src={
        row.creation === "created"
          ? listingDesignThumbnailUrl(row.design)
          : batchRowThumbnailUrl(batch, row.id)
      }
      alt=""
    />
  );
  const name = row.deleted ? <s>{row.name}</s> : row.name;
  return (
    <li className={card(!open)}>
      {open ? (
        <Link className={CARD_LINK} to={editorUrl(batch, row)}>
          {thumb}
          <span className={`${ROW_NAME} flex-1`}>{name}</span>
          <span className="chevron" aria-hidden="true" />
        </Link>
      ) : (
        <span className={CARD_HEAD}>
          {thumb}
          <span className={`${ROW_NAME} flex-1`}>{name}</span>
        </span>
      )}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-y-[6px] gap-x-3 m-0 text-md [&_dt]:text-2xs [&_dt]:font-bold [&_dt]:tracking-[0.06em] [&_dt]:uppercase [&_dt]:text-ink-faint [&_dt]:pt-[2px] [&_dd]:m-0 [&_dd]:min-w-0">
        <dt>Status</dt>
        <dd>
          <StatusCell listing={listing} />
        </dd>
        <dt>Shop section</dt>
        <dd>
          <SectionCell listing={listing} sections={sections} onChange={onSection} />
        </dd>
      </dl>
      {(row.reviewable || retryable) && (
        <div className="flex justify-end gap-2 [&_.btn]:min-h-[40px] [&_.btn]:py-0 [&_.btn]:px-4 [&_.btn]:text-md">
          {row.reviewable && <ReviewedSwitch row={row} onReview={onReview} />}
          {retryable && (
            <button type="button" className="btn btn-secondary" onClick={onRetry}>
              Retry
            </button>
          )}
        </div>
      )}
    </li>
  );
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
      <Link className={LINK} to={addDesignsPath(batch.id, batch.pending_add)}>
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
  const setBatch = (next: BatchDetail) => showAnswer(query.queryKey, next);
  const [actionError, setError] = useState("");
  const error = actionError || loadFailure(read);
  const [deleting, setDeleting] = useState(false);
  const isPhone = useIsPhone();

  const rows = batch?.rows ?? [];
  const kinds = rows.map(kindOf);
  const count = (kind: Kind) => kinds.filter((k) => k === kind).length;
  const busy = count("drafting") + count("queued") > 0;
  const listings = rows.filter((row) => row.creation === "created" && !row.deleted);
  const reviewed = listings.filter((row) => row.reviewed).length;
  const [summaries, setSection] = useListingSummaries(listings.map((row) => row.name));
  const sections = useEtsySections();
  const listingOf = (row: BatchRow) =>
    row.creation === "created" && !row.deleted ? summaries.get(row.name) : undefined;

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

  function deleteRecord() {
    setDeleting(false);
    client
      .DELETE("/api/batches/{batch_id}", batchPath(id))
      .then(() => navigate("/batches"))
      .catch((exc: Error) => setError(exc.message));
  }

  const total = rows.length || 1;
  const segments: [number, string][] = [
    [count("drafted"), "var(--color-accent-2)"],
    [count("drafting"), "var(--color-accent)"],
    [count("queued"), "var(--color-neutral-500)"],
    [count("retry"), "var(--color-danger)"],
  ];
  const needRetry = count("retry");
  const concurrency = batch?.concurrency ?? 1;
  const draftingPace =
    concurrency === 1
      ? "Drafting one listing at a time."
      : `Drafting up to ${concurrency} listings at a time.`;
  const settledPace =
    count("stopped") > 0 ? "Drafting stopped. Resume queues the rest." : "Drafting finished.";
  const pace = busy ? `${draftingPace} Work carries on if you close this tab.` : settledPace;

  return (
    <>
      <div className="page-head">
        <Link className="page-head__crumb" to="/batches">
          Batches
        </Link>
        <span className="page-head__sep">/</span>
        {batch ? (
          <>
            <EditableName
              value={batch.label}
              onCommit={(label) => {
                if (label.trim() && label !== batch.label)
                  act(
                    dataOf(
                      client.PATCH("/api/batches/{batch_id}", {
                        ...batchPath(id),
                        body: { label },
                      }),
                    ),
                  );
              }}
              label="Batch label"
              placeholder="Name this batch…"
            />
            <span className="page-head__meta">
              {isPhone ? "Tap the name to rename it" : "Double-click the label to rename it"}
            </span>
          </>
        ) : (
          <h1 className="page-head__title">Batch</h1>
        )}
        <div className="page-head__actions">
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
        </div>
      </div>

      {error && (
        <p className="app__status" role="alert">
          {error}
        </p>
      )}

      {batch && (
        <>
          <PendingAdd batch={batch} />
          <div
            className="flex h-[6px] rounded-[99px] overflow-hidden bg-neutral-300 mb-3 [&>span]:block [&>span]:h-full"
            aria-hidden="true"
          >
            {segments.map(([n, color]) => (
              <span key={color} style={{ width: `${(n / total) * 100}%`, background: color }} />
            ))}
          </div>

          <div className={COUNTS}>
            <Count dot="ok">
              <strong>{count("drafted")}</strong> drafted
            </Count>
            <Count dot="busy">
              <strong>{count("drafting")}</strong> drafting
            </Count>
            <Count dot="idle">
              <strong>{count("queued")}</strong> queued
            </Count>
            <Count dot="error">
              <strong>{needRetry}</strong> need retry
            </Count>
            {count("stopped") > 0 && (
              <Count className="text-ink-soft">
                <strong>{count("stopped")}</strong> stopped
              </Count>
            )}
            {count("deployed") > 0 && (
              <Count className="text-ink-soft">
                <strong>{count("deployed")}</strong> cancelled for deploy
              </Count>
            )}
            {count("deleted") > 0 && (
              <Count className="text-ink-soft">
                <strong>{count("deleted")}</strong> deleted
              </Count>
            )}
            <span className="flex-1" />
            <Count>
              <strong>
                {reviewed} of {listings.length}
              </strong>{" "}
              reviewed
            </Count>
            <BatchDeployReviewedButton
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
          </div>

          <p className="text-sm text-ink-soft" style={{ margin: "0 0 var(--space-3)" }}>
            Created {createdAt(batch.created_at)} from {batch.listing_template}. {pace} Briefs are
            written for you; titles, tags and the description lead wait for you to accept them in
            each listing.
          </p>

          {isPhone ? (
            <ul className={CARDS} aria-label="Listings in this batch">
              {rows.map((row, index) => (
                <PhoneRowCard
                  key={row.id}
                  batch={id}
                  row={row}
                  listing={listingOf(row)}
                  sections={sections}
                  onSection={(section) => changeSection(row.name, section)}
                  retryable={isRetryable(kinds[index])}
                  onReview={(next) => review(row.id, next)}
                  onRetry={() => retry(row.id)}
                />
              ))}
            </ul>
          ) : (
            <table className="listings bc-table">
              <thead>
                <tr>
                  <th style={{ width: "22%" }}>Listing</th>
                  <th>Status</th>
                  <th style={{ width: "20%" }}>Shop section</th>
                  <th style={{ width: "14%" }}>Reviewed</th>
                  <th className={END}> </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => {
                  const open = row.creation === "created" && !row.deleted;
                  const retryable = isRetryable(kinds[index]);
                  return (
                    <tr key={row.id} className={open ? undefined : MUTED_ROW}>
                      <td>
                        <span className={CELL}>
                          {open ? (
                            <ListingHover
                              listing={summaries.get(row.name) ?? null}
                              thumb={
                                <img
                                  className="listing-thumb"
                                  src={listingDesignThumbnailUrl(row.design)}
                                  alt=""
                                />
                              }
                            >
                              <Link className="listing-row__link" to={editorUrl(id, row)}>
                                {row.name}
                              </Link>
                            </ListingHover>
                          ) : (
                            <img
                              className="listing-thumb"
                              src={
                                row.creation === "created"
                                  ? listingDesignThumbnailUrl(row.design)
                                  : batchRowThumbnailUrl(id, row.id)
                              }
                              alt=""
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
                        <ReviewedCell row={row} onReview={(next) => review(row.id, next)} />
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
          )}

          <div className={`${ROW} mt-4 phone:flex-col phone:[align-items:stretch] phone:gap-2`}>
            <span className="text-sm text-ink-soft">
              Deleting the batch record keeps every listing, design and brief it created.
            </span>
            <button
              type="button"
              className={`${QUIET} phone:min-h-[44px] phone:text-md`}
              onClick={() => setDeleting(true)}
            >
              <TrashIcon className={BUTTON_ICON} />
              Delete batch record
            </button>
          </div>
        </>
      )}

      {deleting && (
        <ConfirmDialog
          title={`Delete the record of ${batch?.label ?? "this batch"}?`}
          confirmLabel="Delete record"
          details={DELETE_DETAILS}
          onConfirm={deleteRecord}
          onCancel={() => setDeleting(false)}
        />
      )}
    </>
  );
}
