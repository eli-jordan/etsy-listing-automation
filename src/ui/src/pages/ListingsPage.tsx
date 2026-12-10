import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { useCallback, useMemo, useState } from "react";
import { PageHead } from "../components/ui/PageHead";
import { Link, useNavigate } from "react-router-dom";
import { deleteListing, patchListing } from "../api/listings";
import { listingsQuery } from "../api/queries";
import { latestRun, startRun } from "../api/runs";
import { reviewRunAction, runReviewUrl } from "./batchDeploy/reviewRunAction";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { ListingHover } from "../components/ListingHover";
import { OpenInMenu } from "../components/OpenInMenu";
import { Tip } from "../components/ui/Tip";
import { hasOpenTargets } from "../components/openOn";
import { STATUS_HINT, STATUS_LABELS, STATUS_TAG, StatusTag } from "../components/StatusTag";
import { FilterSearch } from "../components/FilterSearch";
import { optionsOf } from "../components/filterTokens";
import { useAddressFilters } from "../hooks/useAddressFilters";
import { ListCards } from "../phone/ListCard";
import { useIsPhone } from "../phone/usePhone";
import type { ListingStatus, ListingSummary } from "../types";
import { BatchCandidateControl } from "./batchDeploy/BatchCandidateControl";
import { candidateNames } from "./batchDeploy/batchDeployPresentation";
import {
  deleteDetails,
  deleteLabel,
  deleteTitle,
  GESTURE_LABELS,
  type Gesture,
  LIFECYCLE_OF,
} from "./listingLifecycle";
import { CustomTag, OrdersLink } from "./listings/customListings";
import { ListingCard } from "./listings/ListingCard";
import {
  isKind,
  KIND_LABELS,
  KINDS,
  type OrderCount,
  useOrderCounts,
} from "./listings/listingKinds";
import { useData } from "../shell/query";

type Filter = "all" | ListingStatus;

const FILTERS: Filter[] = ["all", ...(Object.keys(STATUS_LABELS) as ListingStatus[])];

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
  "ml-1 border border-divider [background:transparent] p-[3px_8px] font-body text-sm leading-[1.2] font-medium text-ink-soft hover:not-disabled:[border-color:color-mix(in_srgb,var(--color-danger)_28%,transparent)] hover:not-disabled:[background:color-mix(in_srgb,var(--color-danger)_16%,var(--color-bg))] hover:not-disabled:text-danger-700";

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
            <td className="text-ink-soft text-sm">{row.garment_profile}</td>
            <td>
              <span className="inline-flex items-center gap-[6px]">
                <StatusTag status={row.status} />
                {(row.gestures ?? []).includes("cancel") && (
                  <span className={STATUS_TAG}>
                    <button
                      type="button"
                      className="flex-none border border-divider [background:transparent] px-[6px] py-[3px] font-body text-sm leading-[1.2] font-medium text-ink-soft hover:not-disabled:border-ink-45 hover:not-disabled:[background:color-mix(in_srgb,var(--color-text)_8%,transparent)] hover:not-disabled:text-text [&_svg]:block [&_svg]:h-[1.2em] [&_svg]:w-auto"
                      aria-label="Undo mark for delete"
                      onClick={() => onGesture(row, "cancel")}
                    >
                      <UndoMarkIcon />
                    </button>
                    <Tip className={STATUS_HINT}>Undo mark for delete</Tip>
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

/** Status and type, in the address (`?status=`, `?type=`), as chips in the search field. */
function useListFilters() {
  const { param, set, query, setQuery } = useAddressFilters();
  const filter = FILTERS.find((f) => f === param("status")) ?? "all";
  const kind = KINDS.find((k) => k === param("type")) ?? "all";
  const groups = (listings: ListingSummary[]) => [
    {
      key: "status",
      title: "Status",
      value: filter,
      options: optionsOf(listings, (row) => row.status, STATUS_LABELS, filter),
      onChange: (value: string) => set("status", value === "all" ? "" : value),
    },
    {
      key: "type",
      title: "Type",
      value: kind,
      options: optionsOf(
        listings,
        (row) => (row.kind === "custom" ? "custom" : "stock"),
        KIND_LABELS,
        kind,
      ),
      onChange: (value: string) => set("type", value === "all" ? "" : value),
    },
  ];
  return { filter, kind, query, setQuery, groups };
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

type WorkspaceRun = Awaited<ReturnType<typeof latestRun>>;

const loadWorkspaceRun = () => latestRun({ scope: "workspace" }).catch(() => null);

/** While a plan of every listing runs, the rows show its progress. */
const pollWhileRunning = (run: WorkspaceRun | undefined) => (run && !run.finished ? 500 : false);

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
  const { filter, kind, query, setQuery, groups } = useListFilters();
  const orders = useOrderCounts(listings);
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
      navigate(runReviewUrl(await startRun({ kind: "plan", scope: "workspace", publish: false })));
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
      <PageHead
        title="Listings"
        {...(listings === null ? {} : { meta: `${rows.length} shown` })}
        moreTitle="Listings"
        more={
          <Link className="btn-quiet action-link" to="/listings/new">
            <PlusIcon weight="bold" aria-hidden="true" />
            New listing
          </Link>
        }
        actions={
          <>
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
            {!isPhone && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => navigate("/listings/new")}
              >
                + New listing
              </button>
            )}
          </>
        }
      />

      {listings !== null && (
        <FilterSearch
          groups={groups(listings)}
          query={query}
          onQuery={setQuery}
          label="listings"
          placeholder="Search listings…"
          total={listings.length}
        />
      )}

      <p className="app__status" role="status">
        {status}
      </p>

      {isPhone ? (
        <ListCards label="Listings">
          {rows.map((row) => (
            <ListingCard
              key={row.name}
              row={row}
              count={row.kind === "custom" ? orders.get(row.name) : undefined}
              onGesture={(listing, gesture) => void runGesture(listing, gesture)}
            />
          ))}
        </ListCards>
      ) : (
        <ListingsTable
          rows={rows}
          orders={orders}
          onGesture={(row, gesture) => void runGesture(row, gesture)}
        />
      )}

      {listings !== null && rows.length === 0 && !status && (
        <p className="text-ink-soft">No listings match.</p>
      )}

      {pendingDelete !== null && (
        <ConfirmDialog
          title={deleteTitle(pendingDelete)}
          confirmLabel={deleteLabel(pendingDelete)}
          danger
          details={deleteDetails(pendingDelete)}
          onConfirm={() => void confirmDelete()}
          onCancel={() => setPendingDelete(null)}
        />
      )}
    </div>
  );
}
