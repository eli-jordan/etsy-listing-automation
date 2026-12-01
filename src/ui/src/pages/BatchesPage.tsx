import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { listBatches, type BatchIndexEntry, type BatchStatus } from "../api/batches";
import { useIsPhone, useIsPhoneLandscape } from "../phone/usePhone";
import { created, destination, STATUS_LABELS } from "./batches/batchIndex";
import { BatchStatusTag, Failures } from "./batches/BatchStatusTag";
import { useFabHiddenOnScroll } from "./phoneLists/fabScroll";

type Filter = "all" | BatchStatus;

const STATUSES = Object.keys(STATUS_LABELS) as BatchStatus[];

/** Whether a batch row offers + Add designs. Off while `/batches/:id/add`
 * has no upload step, so no row shows a button that leads nowhere. */
const ADD_DESIGNS = false;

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

/** Search and Status live in state; Template lives in `?template=`, where a
 * template card's Used by N batches sets it. */
function useBatchFilters(entries: BatchIndexEntry[]) {
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<Filter>("all");
  const template = params.get("template") ?? "";

  function setTemplate(next: string) {
    const updated = new URLSearchParams(params);
    if (next === "") updated.delete("template");
    else updated.set("template", next);
    setParams(updated, { replace: true });
  }

  const inTemplate = useMemo(
    () => entries.filter((entry) => template === "" || entry.listing_template === template),
    [entries, template],
  );
  const rows = inTemplate.filter(
    (entry) => matches(entry, query) && (status === "all" || entry.status === status),
  );
  return { query, setQuery, status, setStatus, template, setTemplate, inTemplate, rows };
}

function templateOptions(entries: BatchIndexEntry[], chosen: string): string[] {
  const names = new Set(entries.map((entry) => entry.listing_template));
  if (chosen !== "") names.add(chosen);
  return [...names].sort((a, b) => a.localeCompare(b));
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
  if (!ADD_DESIGNS) return null;
  return (
    <Link
      className="btn btn-ghost"
      to={`/batches/${encodeURIComponent(entry.id)}/add`}
      onClick={(event) => event.stopPropagation()}
    >
      + Add designs
    </Link>
  );
}

function BatchesTable({ rows }: { rows: BatchIndexEntry[] }) {
  const navigate = useNavigate();
  return (
    <table className="listings bc-table">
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
            className="bc-tr--link"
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
              <Failures entry={entry} style={{ marginLeft: 8 }} />
            </td>
            <td className="bc-muted" style={{ whiteSpace: "nowrap" }}>
              {entry.listing_template}
            </td>
            <td>
              {entry.kind === "staging" ? (
                <span className="bc-muted">{size(entry)}</span>
              ) : (
                entry.listings
              )}
            </td>
            <td className="bc-muted" style={{ whiteSpace: "nowrap" }}>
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
    <ul className="m-list" aria-label="Batches">
      {rows.map((entry) => (
        <li key={`${entry.kind}-${entry.id}`} className="m-row">
          <Link className="m-row__main m-row__main--stack" to={destination(entry)}>
            <span className="m-row__text">
              <span className="m-row__top">
                <span className="m-row__name">{entry.label}</span>
                <BatchStatusTag status={entry.status} />
              </span>
              <Failures entry={entry} />
              <span className="m-row__sub">
                {entry.listing_template} · {size(entry)} · {created(entry.created_at)}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Only statuses some batch has get a chip, as on the Listings page. */
function StatusChips({
  entries,
  value,
  onChange,
}: {
  entries: BatchIndexEntry[];
  value: Filter;
  onChange: (next: Filter) => void;
}) {
  const counts = new Map<BatchStatus, number>();
  for (const entry of entries) counts.set(entry.status, (counts.get(entry.status) ?? 0) + 1);
  const chips: { key: Filter; label: string; count: number }[] = [
    { key: "all", label: "All", count: entries.length },
    ...STATUSES.filter((status) => counts.has(status) || status === value).map((status) => ({
      key: status,
      label: STATUS_LABELS[status],
      count: counts.get(status) ?? 0,
    })),
  ];
  return (
    <div className="m-chips" role="radiogroup" aria-label="Status">
      {chips.map((chip) => (
        <button
          key={chip.key}
          type="button"
          role="radio"
          aria-checked={chip.key === value}
          className={chip.key === value ? "m-chip m-chip--on" : "m-chip"}
          onClick={() => onChange(chip.key)}
        >
          {chip.label}
          <span className="m-chip__count">{chip.count}</span>
        </button>
      ))}
    </div>
  );
}

/** A phone has no Template filter, but a `?template=` link from a template
 * card still filters; this chip names that template and clears it. */
function TemplateChip({ template, onClear }: { template: string; onClear: () => void }) {
  return (
    <div className="m-chips">
      <button
        type="button"
        className="m-chip m-chip--on"
        aria-label={`Clear template ${template}`}
        onClick={onClear}
      >
        {template}
        <span aria-hidden="true">×</span>
      </button>
    </div>
  );
}

function DesktopFilters({
  entries,
  filters,
}: {
  entries: BatchIndexEntry[];
  filters: ReturnType<typeof useBatchFilters>;
}) {
  return (
    <>
      <label className="toolbar__filter">
        <span className="toolbar__filter-label">Status</span>
        <select
          className="input"
          value={filters.status}
          onChange={(event) => filters.setStatus(event.target.value as Filter)}
        >
          <option value="all">All</option>
          {STATUSES.map((status) => (
            <option key={status} value={status}>
              {STATUS_LABELS[status]}
            </option>
          ))}
        </select>
      </label>
      <label className="toolbar__filter">
        <span className="toolbar__filter-label">Template</span>
        <select
          className="input"
          value={filters.template}
          onChange={(event) => filters.setTemplate(event.target.value)}
        >
          <option value="">Any</option>
          {templateOptions(entries, filters.template).map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

function EmptyState() {
  return (
    <div className="bc-empty">
      <p className="bc-empty__title">No batches yet</p>
      <p className="bc-muted bc-small">
        Start one from a listing template, or upload designs to a new batch.
      </p>
      <Link className="btn btn-primary" to="/batches/new">
        New batch
      </Link>
    </div>
  );
}

function useBatchIndex() {
  const [entries, setEntries] = useState<BatchIndexEntry[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    listBatches()
      .then((loaded) => current && setEntries(loaded))
      .catch(() => current && setError("Batches could not be loaded."));
    return () => {
      current = false;
    };
  }, []);
  return { entries, error };
}

export function BatchesPage() {
  const { entries, error } = useBatchIndex();
  const all = entries ?? [];
  const filters = useBatchFilters(all);
  const isPhone = useIsPhone();
  const isPhoneSideways = useIsPhoneLandscape();
  const floatingNew = isPhone && !isPhoneSideways;
  const fabHidden = useFabHiddenOnScroll(floatingNew);
  const navigate = useNavigate();
  const empty = entries !== null && entries.length === 0;

  return (
    <>
      <div className="page-head">
        <h1 className="page-head__title">Batches</h1>
        {entries !== null && !empty && (
          <span className="page-head__meta">{filters.rows.length} shown</span>
        )}
        {!floatingNew && !empty && (
          <div className="page-head__actions">
            <Link className="btn btn-primary" to="/batches/new">
              + New batch
            </Link>
          </div>
        )}
      </div>

      {error && (
        <p className="app__status" role="alert">
          {error}
        </p>
      )}

      {empty && <EmptyState />}

      {entries !== null && !empty && (
        <>
          <div className="toolbar">
            <input
              className="input toolbar__search"
              type="text"
              placeholder="Search batches…"
              value={filters.query}
              onChange={(event) => filters.setQuery(event.target.value)}
            />
            {isPhone ? (
              <StatusChips
                entries={filters.inTemplate}
                value={filters.status}
                onChange={filters.setStatus}
              />
            ) : (
              <DesktopFilters entries={all} filters={filters} />
            )}
          </div>
          {isPhone && filters.template !== "" && (
            <TemplateChip template={filters.template} onClear={() => filters.setTemplate("")} />
          )}

          {isPhone ? (
            <PhoneBatchList rows={filters.rows} />
          ) : (
            filters.rows.length > 0 && <BatchesTable rows={filters.rows} />
          )}
          {filters.rows.length === 0 && <p className="text-muted">No batches match.</p>}
        </>
      )}

      {floatingNew && !empty && (
        <button
          type="button"
          className={fabHidden ? "m-fab m-fab--hidden" : "m-fab"}
          aria-label="New batch"
          onClick={() => navigate("/batches/new")}
        >
          <span aria-hidden="true">+</span>
        </button>
      )}
    </>
  );
}
