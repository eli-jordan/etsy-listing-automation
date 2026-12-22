import { Link, useNavigate } from "react-router-dom";
import { apiQuery, $api } from "../api/client";
import { batchQuery, type BatchIndexEntry } from "../api/batches";
import { listingsQuery, workspaceQuery } from "../api/queries";
import { orderImageUrl, type OrderRow } from "../api/orders";
import { rowThumbnail } from "../pages/batches/rowKinds";
import { useNow } from "../hooks/useNow";
import { relativeDay } from "../pages/orders/orderText";
import { CompactStageChain } from "../pages/orders/StageChain";
import { OrderStatusTag } from "../pages/orders/OrderStatusTag";
import { useOrderList } from "../pages/orders/useOrderList";
import { PinImage } from "../pages/pinterest/pieces";
import { toReview, weekQuery } from "../pages/pinterest/week";
import "../pages/pinterest/pinterest.css";
import { useData } from "../shell/query";
import { usePageUsable } from "../telemetry/usable";

const batches = apiQuery($api.queryOptions("get", "/api/batches"));

function Job({ row, lead }: { row: OrderRow; lead: boolean }) {
  const now = useNow();
  const { primary } = row.next_step;
  return (
    <Link className={`px-job ${lead ? "px-job--lead" : ""}`} to={`/orders/${row.receipt}`}>
      {!row.photo && !lead && <span className="px-job__blank">{row.buyer_first_name?.[0]}</span>}
      {row.photo && (
        <img src={orderImageUrl(row.receipt, row.photo, lead ? "editor" : "thumbnail")} alt="" />
      )}
      <span className="px-job__text">
        {lead && (
          <span className="px-job__top">
            <OrderStatusTag tone={row.tone} label={row.label} />
            <CompactStageChain stages={row.stages} waiting={false} />
          </span>
        )}
        <b>{row.next_step.title}</b>
        <small>
          {[
            row.buyer_first_name,
            Object.values(row.answers).find((a) => !a.startsWith("photo/")),
            row.variant,
          ]
            .filter(Boolean)
            .join(" · ")}
        </small>
        {lead && primary && <span className="btn btn-primary">{primary.label}</span>}
      </span>
      {row.ship_by && (
        <span className="px-due">
          <small>Ship</small>
          {relativeDay(row.ship_by, now).toLowerCase()}
        </span>
      )}
    </Link>
  );
}

function BatchCard({ entry }: { entry: BatchIndexEntry }) {
  const rows = useData(batchQuery(entry.id)).data?.rows ?? [];
  return (
    <Link className="px-side" to={`/batches/${entry.id}`}>
      <span className="px-fan">
        {rows.slice(0, 5).map((row) => (
          <img key={row.id} src={rowThumbnail(entry.id, row)} alt="" />
        ))}
      </span>
      <b>{entry.label}</b>
      <span className="px-bar">
        <i style={{ width: `${Math.max(3, (100 * entry.reviewed) / entry.listings)}%` }} />
      </span>
      <small>
        {entry.reviewed} of {entry.listings} reviewed
      </small>
    </Link>
  );
}

export function Today() {
  const navigate = useNavigate();
  const now = useNow();
  const orders = (useOrderList().list?.orders ?? [])
    .filter((row) => row.group === "needs_you")
    .sort((a, b) => (a.ship_by ?? "9").localeCompare(b.ship_by ?? "9"));
  const listings = useData(listingsQuery).data ?? null;
  const week = useData(weekQuery).data;
  const review = (useData(batches).data ?? []).filter(
    (b) => b.kind === "batch" && b.status === "in_review",
  );
  usePageUsable(listings !== null);
  const pins = week?.slots.flatMap((s) => (s.pin ? [s.pin] : [])) ?? [];
  const waiting = week?.status === "ready" ? toReview(week) : 0;
  const count = (status: string) => listings?.filter((l) => l.status === status).length ?? 0;
  const [first, ...rest] = orders;
  useData(workspaceQuery);
  return (
    <div className="px-today">
      <header className="px-today__head">
        <div>
          <h1>Today</h1>
          <p>
            {orders.length} orders need you
            {first?.ship_by && (
              <>, the first ships {relativeDay(first.ship_by, now).toLowerCase()}</>
            )}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => navigate("/listings/new")}
        >
          + New listing
        </button>
      </header>
      <div className="px-today__grid">
        <section aria-label="Orders to do">
          {first && <Job row={first} lead />}
          <div className="px-jobs">
            {rest.map((row) => (
              <Job key={row.receipt} row={row} lead={false} />
            ))}
          </div>
        </section>
        <aside>
          {waiting > 0 && (
            <Link className="px-side" to="/pinterest">
              <span className="px-fan px-fan--pins">
                {pins.slice(0, 5).map((p) => (
                  <PinImage key={p.id} pin={p} />
                ))}
              </span>
              <b>Next week's pins</b>
              <small>{waiting} to approve</small>
            </Link>
          )}
          {review.slice(0, 2).map((entry) => (
            <BatchCard key={entry.id} entry={entry} />
          ))}
          <nav className="px-shop" aria-label="Your shop">
            <Link to="/listings?status=draft">
              <b>{count("draft")}</b> drafts
            </Link>
            <Link to="/listings?status=deployed">
              <b>{count("deployed")}</b> to publish
            </Link>
            <Link to="/listings?status=live">
              <b>{count("live")}</b> live
            </Link>
          </nav>
        </aside>
      </div>
    </div>
  );
}
