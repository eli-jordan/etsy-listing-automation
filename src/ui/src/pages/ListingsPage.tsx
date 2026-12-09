import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { deleteListing, patchListing } from "../api/listings";
import { listingsQuery } from "../api/queries";
import { createRun, currentWorkspaceRun, runIdOf } from "../api/runs";
import { reviewRunAction, runReviewUrl } from "./batchDeploy/reviewRunAction";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { ListingHover } from "../components/ListingHover";
import { OpenInMenu } from "../components/OpenInMenu";
import { hasOpenTargets } from "../components/openOn";
import { STATUS_HINT, STATUS_LABELS, STATUS_TAG, StatusTag } from "../components/StatusTag";
import { useIsPhone, useIsPhoneLandscape } from "../phone/usePhone";
import type { ListingStatus, ListingSummary } from "../types";
import { BatchCandidateControl } from "./batchDeploy/BatchCandidateControl";
import { candidateNames } from "./batchDeploy/batchDeployPresentation";
import { TERMINAL_PHASES } from "./deploy/runPhases";
import {
  deleteDetails,
  deleteLabel,
  deleteTitle,
  GESTURE_LABELS,
  type Gesture,
  LIFECYCLE_OF,
} from "./listingLifecycle";
import { CustomTag, KindFilter, OrdersLink, PhoneKindSwitch } from "./listings/customListings";
import { isKind, KINDS, type Kind, type OrderCount, useOrderCounts } from "./listings/listingKinds";
import { useFabHiddenOnScroll } from "./phoneLists/fabScroll";
import { PhoneListingList, PhoneStatusChips } from "./phoneLists/PhoneListingList";
import { useData } from "../shell/query";

type Filter = "all" | ListingStatus;

const FILTERS: Filter[] = ["all", ...(Object.keys(STATUS_LABELS) as ListingStatus[])];

const FILTER_LABELS: Record<Filter, string> = { all: "All statuses", ...STATUS_LABELS };

function filterFrom(param: string | null): Filter {
  return FILTERS.find((f) => f === param) ?? "all";
}

function gestureLabel(row: ListingSummary, gesture: Gesture): string {
  return gesture === "delete" ? deleteLabel(row) : GESTURE_LABELS[gesture];
}

function UndoMarkIcon() {
  return (
    <svg viewBox="0 0 14 16" aria-hidden="true">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M5.4 2.6 2.2 5.6l3.2 3M2.2 5.6h7.6A3.1 3.1 0 0 1 9.8 11.8H4.2"
      />
    </svg>
  );
}

/** Delete, quieter than the other row actions until hovered. */
const QUIET =
  "ml-1 border border-divider [background:transparent] p-[3px_8px] font-body text-[12px] leading-[1.2] font-medium text-ink-55 hover:not-disabled:[border-color:color-mix(in_srgb,var(--color-danger)_28%,transparent)] hover:not-disabled:[background:color-mix(in_srgb,var(--color-danger)_16%,var(--color-bg))] hover:not-disabled:text-danger-700";

function ListingsTable({
  rows,
  orders,
  onGesture,
}: {
  rows: ListingSummary[];
  orders: Map<string, OrderCount>;
  onGesture: (row: ListingSummary, gesture: Gesture) => void;
}) {
  const navigate = useNavigate();
  return (
    <table className="listings">
      <thead>
        <tr>
          <th>Listing</th>
          <th>Garment</th>
          <th>Status</th>
          <th className="listings__actions"> </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.name}>
            <td>
              <div className="flex items-center gap-[6px]">
                <ListingHover listing={row}>
                  <button
                    type="button"
                    className="listing-row__link"
                    onClick={() => navigate(`/listings/${encodeURIComponent(row.name)}`)}
                  >
                    {row.name}
                  </button>
                </ListingHover>
                {row.kind === "custom" && <CustomTag />}
                {hasOpenTargets(row.etsy_listing_id, row.printify_product_id) && (
                  <OpenInMenu
                    etsyListingId={row.etsy_listing_id}
                    printifyProductId={row.printify_product_id}
                  />
                )}
                {row.issue_counts.block > 0 && (
                  <span className="tab-badge tab-badge--block">{row.issue_counts.block}</span>
                )}
                {row.issue_counts.block === 0 && row.issue_counts.warn > 0 && (
                  <span className="tab-badge tab-badge--warn">{row.issue_counts.warn}</span>
                )}
              </div>
            </td>
            <td className="text-ink-60 text-[12.5px]">{row.garment_profile}</td>
            <td>
              <span className="inline-flex items-center gap-[6px]">
                <StatusTag status={row.status} />
                {(row.gestures ?? []).includes("cancel") && (
                  <span className={STATUS_TAG}>
                    <button
                      type="button"
                      className="flex-none border border-divider [background:transparent] px-[6px] py-[3px] font-body text-[12px] leading-[1.2] font-medium text-ink-55 hover:not-disabled:border-ink-45 hover:not-disabled:[background:color-mix(in_srgb,var(--color-text)_8%,transparent)] hover:not-disabled:text-text [&_svg]:block [&_svg]:h-[1.2em] [&_svg]:w-auto"
                      aria-label="Undo mark for delete"
                      onClick={() => onGesture(row, "cancel")}
                    >
                      <UndoMarkIcon />
                    </button>
                    <span className={STATUS_HINT} role="tooltip">
                      Undo mark for delete
                    </span>
                  </span>
                )}
              </span>
            </td>
            <td className="listings__actions">
              <OrdersLink listing={row.name} count={orders.get(row.name)} className="font-body" />
              {(row.gestures ?? [])
                .filter((gesture) => gesture !== "cancel")
                .map((gesture) => (
                  <button
                    key={gesture}
                    type="button"
                    className={gesture === "delete" ? QUIET : "btn btn-ghost"}
                    onClick={() => onGesture(row, gesture)}
                  >
                    {gestureLabel(row, gesture)}
                  </button>
                ))}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function StatusFilter({ value, onChange }: { value: Filter; onChange: (filter: Filter) => void }) {
  return (
    <label className="toolbar__filter">
      <span className="toolbar__filter-label">Status</span>
      <select
        className="input"
        value={value}
        onChange={(event) => onChange(event.target.value as Filter)}
      >
        {FILTERS.map((f) => (
          <option key={f} value={f}>
            {FILTER_LABELS[f]}
          </option>
        ))}
      </select>
    </label>
  );
}

function useListFilters(isPhone: boolean) {
  // On a phone the filter and the search live in the address (`?status=`,
  // `?q=`, both replaced rather than pushed), so Back from a listing comes
  // back to the same list, and a Dashboard count or the Listings tab (which
  // drops `?status=`) chooses the filter. The desktop keeps both in state.
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState(() => (isPhone ? (params.get("q") ?? "") : ""));
  const [desktopFilter, setDesktopFilter] = useState<Filter>("all");
  const [desktopKind, setDesktopKind] = useState<Kind>("all");
  const filter = isPhone ? filterFrom(params.get("status")) : desktopFilter;
  const addressKind = params.get("kind");
  const kind = isPhone ? (KINDS.find((k) => k === addressKind) ?? "all") : desktopKind;
  // `params` lags a render behind setParams, so each edit builds on the last address asked for.
  const latestParams = useRef(params);
  useLayoutEffect(() => {
    latestParams.current = params;
  }, [params]);
  const replaceParam = useCallback(
    (name: string, value: string) => {
      const updated = new URLSearchParams(latestParams.current);
      if (value === "") updated.delete(name);
      else updated.set(name, value);
      latestParams.current = updated;
      setParams(updated, { replace: true });
    },
    [setParams],
  );
  const setPhoneFilter = useCallback(
    (next: Filter) => replaceParam("status", next === "all" ? "" : next),
    [replaceParam],
  );
  const setKind = useCallback(
    (next: Kind) => {
      if (!isPhone) return setDesktopKind(next);
      replaceParam("kind", next === "all" ? "" : next);
    },
    [isPhone, replaceParam],
  );
  const addressQuery = params.get("q") ?? "";
  useEffect(
    function copySearchToAddress() {
      if (!isPhone || addressQuery === query) return;
      replaceParam("q", query);
    },
    [isPhone, addressQuery, query, replaceParam],
  );
  return { filter, setPhoneFilter, setDesktopFilter, kind, setKind, query, setQuery };
}

interface Loaded {
  dataUpdatedAt: number;
  errorUpdatedAt: number;
  error: Error | null;
}

/** The newest of an action's failure and the list's last load: a load that lands after a
 * failure clears it, since the fresh list answers it. */
function statusNow(failure: { text: string; at: number }, loaded: Loaded): string {
  if (failure.at > loaded.dataUpdatedAt && failure.at > loaded.errorUpdatedAt) return failure.text;
  return loaded.error ? "failed to load listings" : "";
}

type WorkspaceRun = Awaited<ReturnType<typeof currentWorkspaceRun>>;

const loadWorkspaceRun = () => currentWorkspaceRun().catch(() => null);

/** While a plan of every listing runs, the rows show its progress. */
const pollWhileRunning = (run: WorkspaceRun | undefined) =>
  run && !TERMINAL_PHASES.has(run.phase) ? 500 : false;

export function ListingsPage() {
  const [failure, setFailure] = useState({ text: "", at: 0 });
  const setStatus = useCallback((text: string) => setFailure({ text, at: Date.now() }), []);
  const run = useData({
    queryKey: ["workspace-run"],
    queryFn: loadWorkspaceRun,
    meta: { refresh: "page" },
    refetchInterval: (query) => pollWhileRunning(query.state.data),
  });
  const workspaceRun = run.data ?? null;
  const loaded = useData({
    ...listingsQuery,
    meta: { refresh: "page" },
    refetchInterval: pollWhileRunning(run.data),
  });
  const listings = loaded.data ?? null;
  const status = statusNow(failure, loaded);
  const isPhone = useIsPhone();
  const { filter, setPhoneFilter, setDesktopFilter, kind, setKind, query, setQuery } =
    useListFilters(isPhone);
  const orders = useOrderCounts(listings);
  const isPhoneSideways = useIsPhoneLandscape();
  const floatingNew = isPhone && !isPhoneSideways;
  const fabHidden = useFabHiddenOnScroll(floatingNew);
  const [pendingDelete, setPendingDelete] = useState<ListingSummary | null>(null);
  const navigate = useNavigate();

  const { refetch: reloadListings } = loaded;
  const { refetch: reloadRun } = run;
  const refresh = useCallback(
    () => Promise.all([reloadListings(), reloadRun()]),
    [reloadListings, reloadRun],
  );

  const startBatchPlan = useCallback(async () => {
    setStatus("");
    try {
      const result = await createRun({ kind: "plan", scope: "workspace", publish: false });
      navigate(runReviewUrl(runIdOf(result)));
    } catch {
      setStatus("could not start a workspace plan");
    }
  }, [navigate, setStatus]);

  const workspaceAction = useMemo(() => reviewRunAction(workspaceRun), [workspaceRun]);

  const runGesture = useCallback(
    async (row: ListingSummary, gesture: Gesture) => {
      if (gesture === "delete") {
        setPendingDelete(row);
        return;
      }
      try {
        await patchListing(row.name, { lifecycle: LIFECYCLE_OF[gesture] });
        void refresh();
      } catch {
        setStatus(`could not ${GESTURE_LABELS[gesture].toLowerCase()} ${row.name}`);
      }
    },
    [refresh, setStatus],
  );

  const confirmDelete = useCallback(async () => {
    if (pendingDelete === null) return;
    const name = pendingDelete.name;
    setPendingDelete(null);
    try {
      await deleteListing(name);
      void refresh();
    } catch {
      setStatus(`could not delete ${name}`);
    }
  }, [pendingDelete, refresh, setStatus]);

  const rows = useMemo(
    () =>
      (listings ?? [])
        .filter((l) => filter === "all" || l.status === filter)
        .filter((l) => isKind(kind, l))
        .filter((l) => l.name.toLowerCase().includes(query.toLowerCase())),
    [listings, filter, kind, query],
  );

  return (
    <div>
      <div className="page-head">
        <h1 className="page-head__title">Listings</h1>
        {listings !== null && <span className="page-head__meta">{rows.length} shown</span>}
        <div className="page-head__actions">
          {workspaceAction !== null && workspaceRun !== null && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => navigate(runReviewUrl(workspaceRun.id))}
            >
              {workspaceAction.prefix} · {workspaceAction.label} →
            </button>
          )}
          <BatchCandidateControl
            names={candidateNames(listings ?? [])}
            onDeploy={() => void startBatchPlan()}
          />
          {/* The editor's design switch picks one design file or designed per order. */}
          {!floatingNew && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => navigate("/listings/new")}
            >
              + New listing
            </button>
          )}
        </div>
      </div>

      <div className="toolbar">
        <input
          className="input toolbar__search"
          type="text"
          placeholder="Search listings…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {isPhone ? (
          listings !== null && (
            <>
              <PhoneKindSwitch value={kind} onChange={setKind} />
              <PhoneStatusChips listings={listings} value={filter} onChange={setPhoneFilter} />
            </>
          )
        ) : (
          <>
            <KindFilter value={kind} onChange={setKind} />
            <StatusFilter value={filter} onChange={setDesktopFilter} />
          </>
        )}
      </div>

      <p className="app__status" role="status">
        {status}
      </p>

      {isPhone ? (
        <PhoneListingList
          rows={rows}
          orders={orders}
          onOpen={(row) => navigate(`/listings/${encodeURIComponent(row.name)}`)}
          onGesture={(row, gesture) => void runGesture(row, gesture)}
        />
      ) : (
        <ListingsTable
          rows={rows}
          orders={orders}
          onGesture={(row, gesture) => void runGesture(row, gesture)}
        />
      )}

      {listings !== null && rows.length === 0 && !status && (
        <p className="text-muted">No listings match.</p>
      )}

      {floatingNew && (
        <button
          type="button"
          className={fabHidden ? "m-fab m-fab--hidden" : "m-fab"}
          aria-label="New listing"
          onClick={() => navigate("/listings/new")}
        >
          <span aria-hidden="true">+</span>
        </button>
      )}

      {pendingDelete !== null && (
        <ConfirmDialog
          title={deleteTitle(pendingDelete)}
          confirmLabel={deleteLabel(pendingDelete)}
          details={deleteDetails(pendingDelete)}
          onConfirm={() => void confirmDelete()}
          onCancel={() => setPendingDelete(null)}
        />
      )}
    </div>
  );
}
