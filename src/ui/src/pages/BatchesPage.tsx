import { PageHead } from "../components/ui/PageHead";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { Link, useNavigate } from "react-router-dom";
import { FilterSearch } from "../components/FilterSearch";
import { type FilterGroup, optionsOf } from "../components/filterTokens";
import { useAddressFilters } from "../hooks/useAddressFilters";
import type { BatchIndexEntry, BatchStatus } from "../api/batches";
import { $api, apiQuery } from "../api/client";
import { useIsPhone } from "../phone/usePhone";
import { addDesignsPath, created, destination, STATUS_LABELS } from "./batches/batchIndex";
import { BatchStatusTag, Failures } from "./batches/BatchStatusTag";
import { LIST, ROW, ROW_MAIN, ROW_NAME, ROW_SUB, ROW_TEXT } from "./phoneLists/styles";
import { useData } from "../shell/query";
import { EmptyState } from "../components/ui/EmptyState";

const STATUSES = Object.keys(STATUS_LABELS) as BatchStatus[];

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function size(entry: BatchIndexEntry): string {
  return entry.kind === "staging"
    ? `${entry.designs} staged`
    : plural(entry.listings, "listing", "listings");
}

function matches(entry: BatchIndexEntry, query: string): boolean {
  const needle = query.trim().toLowerCase();
  return (
    entry.label.toLowerCase().includes(needle) ||
    entry.listing_template.toLowerCase().includes(needle)
  );
}

const TEMPLATE = "template";

/** Search, Status and Template live in the address (`?q=`, `?status=`, `?template=`), where
 * a template card's Used by N batches sets the template. */
function useBatchFilters(entries: BatchIndexEntry[]) {
  const { param, set, query, setQuery } = useAddressFilters();
  const status = STATUSES.find((s) => s === param("status")) ?? "all";
  const template = param(TEMPLATE) || "all";
  const templates = Object.fromEntries(
    [...new Set(entries.map((entry) => entry.listing_template))]
      .sort((x, y) => x.localeCompare(y))
      .map((name) => [name, name]),
  );
  const groups: FilterGroup[] = [
    {
      key: "status",
      title: "Status",
      value: status,
      options: optionsOf(entries, (entry) => entry.status, STATUS_LABELS, status),
      onChange: (value) => set("status", value === "all" ? "" : value),
    },
    {
      key: TEMPLATE,
      title: "Listing template",
      value: template,
      options: optionsOf(entries, (entry) => entry.listing_template, templates, template),
      onChange: (value) => set(TEMPLATE, value === "all" ? "" : value),
    },
  ];
  const rows = entries.filter(
    (entry) =>
      matches(entry, query) &&
      (status === "all" || entry.status === status) &&
      (template === "all" || entry.listing_template === template),
  );
  return { query, setQuery, groups, rows };
}

function RowAction({ entry }: { entry: BatchIndexEntry }) {
  if (entry.kind === "staging") {
    return (
      <Link
        className="btn btn-secondary"
        to={destination(entry)}
        onClick={(event) => event.stopPropagation()}
      >
        Continue staging
      </Link>
    );
  }
  return (
    <Link
      className="btn btn-ghost"
      to={addDesignsPath(entry.id, entry.pending_add)}
      onClick={(event) => event.stopPropagation()}
    >
      + Add designs
    </Link>
  );
}

function BatchesTable({ rows }: { rows: BatchIndexEntry[] }) {
  const navigate = useNavigate();
  return (
    <table className="listings bc-table [&_tbody_tr]:h-[61px]">
      <thead>
        <tr>
          <th>Batch</th>
          <th>Status</th>
          <th>Template</th>
          <th>Listings</th>
          <th>Created</th>
          <th className="listings__actions"> </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((entry) => (
          <tr
            key={`${entry.kind}-${entry.id}`}
            className="cursor-pointer [&:hover>td]:bg-ink-4"
            onClick={() => navigate(destination(entry))}
          >
            <td style={{ whiteSpace: "nowrap" }}>
              <Link
                className="listing-row__link"
                to={destination(entry)}
                onClick={(event) => event.stopPropagation()}
              >
                {entry.label}
              </Link>
            </td>
            <td style={{ whiteSpace: "nowrap" }}>
              <BatchStatusTag status={entry.status} />
              <Failures entry={entry} className="ml-[8px]" />
            </td>
            <td className="text-ink-soft" style={{ whiteSpace: "nowrap" }}>
              {entry.listing_template}
            </td>
            <td>
              {entry.kind === "staging" ? (
                <span className="text-ink-soft">{size(entry)}</span>
              ) : (
                entry.listings
              )}
            </td>
            <td className="text-ink-soft" style={{ whiteSpace: "nowrap" }}>
              {created(entry.created_at)}
            </td>
            <td className="listings__actions">
              <RowAction entry={entry} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function PhoneBatchList({ rows }: { rows: BatchIndexEntry[] }) {
  return (
    <ul className={LIST} aria-label="Batches">
      {rows.map((entry) => (
        <li key={`${entry.kind}-${entry.id}`} className={ROW}>
          <Link className={`${ROW_MAIN} after:chevron`} to={destination(entry)}>
            <span className={ROW_TEXT}>
              <span className="flex items-start justify-between gap-2">
                <span className={ROW_NAME}>{entry.label}</span>
                <BatchStatusTag status={entry.status} />
              </span>
              <Failures entry={entry} />
              <span className={ROW_SUB}>
                {entry.listing_template} · {size(entry)} · {created(entry.created_at)}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function NoBatches() {
  return (
    <EmptyState
      title="No batches yet"
      action={
        <Link className="btn btn-primary" to="/batches/new">
          New batch
        </Link>
      }
    >
      Start one from a listing template, or upload designs to a new batch.
    </EmptyState>
  );
}

function useBatchIndex() {
  const index = useData({
    ...apiQuery($api.queryOptions("get", "/api/batches")),
    meta: { refresh: "page" },
  });
  return { entries: index.data ?? null, error: index.error ? "Batches could not be loaded." : "" };
}

export function BatchesPage() {
  const { entries, error } = useBatchIndex();
  const all = entries ?? [];
  const filters = useBatchFilters(all);
  const isPhone = useIsPhone();
  const empty = entries !== null && entries.length === 0;

  return (
    <>
      <PageHead
        title="Batches"
        {...(entries !== null && !empty ? { meta: `${filters.rows.length} shown` } : {})}
        moreTitle="Batches"
        more={
          <Link className="btn-quiet action-link" to="/batches/new">
            <PlusIcon weight="bold" aria-hidden="true" />
            New batch
          </Link>
        }
        actions={
          !isPhone &&
          !empty && (
            <Link className="btn btn-primary" to="/batches/new">
              + New batch
            </Link>
          )
        }
      />

      {error && (
        <p className="app__status" role="alert">
          {error}
        </p>
      )}

      {empty && <NoBatches />}

      {entries !== null && !empty && (
        <>
          <FilterSearch
            groups={filters.groups}
            query={filters.query}
            onQuery={filters.setQuery}
            label="batches"
            placeholder="Search batches…"
            total={all.length}
          />
          {isPhone ? (
            <PhoneBatchList rows={filters.rows} />
          ) : (
            filters.rows.length > 0 && <BatchesTable rows={filters.rows} />
          )}
          {filters.rows.length === 0 && <p className="text-ink-soft">No batches match.</p>}
        </>
      )}
    </>
  );
}
