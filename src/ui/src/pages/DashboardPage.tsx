import { Link, useNavigate } from "react-router-dom";
import { listingsQuery } from "../api/queries";
import { STATUS_LABELS } from "../components/StatusTag";
import { TurnOnCard } from "./TurnOnCard";
import { IntakeAlert } from "./orders/SyncOrders";
import { useOrderList } from "./orders/useOrderList";
import { useIsPhone } from "../phone/usePhone";
import { useData } from "../shell/query";
import type { ListingStatus } from "../types";

export function DashboardPage() {
  const navigate = useNavigate();
  const read = useData({ ...listingsQuery, meta: { refresh: "page" } });
  const listings = read.data ?? null;
  const status = read.error ? "failed to load listings" : "";
  const isPhone = useIsPhone();
  const orders = useOrderList();

  const counts = (status: ListingStatus) =>
    listings?.filter((l) => l.status === status).length ?? 0;

  const CARDS: { status: ListingStatus; caption: string }[] = [
    { status: "draft", caption: "not applied yet" },
    { status: "deployed", caption: "applied — publish on Etsy" },
    { status: "live", caption: "published on Etsy" },
    { status: "dirty", caption: "live, but edited since" },
  ];

  return (
    <div>
      <div className="page-head">
        <h1 className="page-head__title">Dashboard</h1>
        <div className="page-head__actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => navigate("/listings/new")}
          >
            + New listing
          </button>
        </div>
      </div>

      <TurnOnCard />
      <IntakeAlert list={orders.list} onSynced={orders.setList} />

      {listings !== null && (
        <div className="stat-row">
          {CARDS.map((card) => {
            const body = (
              <>
                <span className="text-[10px] font-bold tracking-[0.09em] uppercase text-ink-55">
                  {STATUS_LABELS[card.status]}
                </span>
                <span className="font-heading text-[34px]">{counts(card.status)}</span>
                <span className="text-[12px] text-ink-60">{card.caption}</span>
              </>
            );
            return isPhone ? (
              <Link
                key={card.status}
                className="card stat-card stat-card--link"
                to={`/listings?status=${card.status}`}
              >
                {body}
              </Link>
            ) : (
              <div key={card.status} className="card stat-card">
                {body}
              </div>
            );
          })}
        </div>
      )}

      <p className="app__status" role="status">
        {status}
      </p>
    </div>
  );
}
