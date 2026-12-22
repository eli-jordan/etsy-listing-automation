import { proto } from "../proto/flags";
import { Today } from "../proto/Today";
import { PageHead } from "../components/ui/PageHead";
import { Link, useNavigate } from "react-router-dom";
import { listingsQuery } from "../api/queries";
import { STATUS_LABELS } from "../components/StatusTag";
import { TurnOnCard } from "./TurnOnCard";
import { PinterestDashboardCard } from "./pinterest/DashboardCard";
import { IntakeAlert } from "./orders/SyncOrders";
import { useOrderList } from "./orders/useOrderList";
import { useIsPhone } from "../phone/usePhone";
import { useData } from "../shell/query";
import type { ListingStatus } from "../types";
import { usePageUsable } from "../telemetry/usable";

/** `stat-row` and `stat-card` are the tests' hooks. Two columns on a phone, four sideways. */
const ROW =
  "stat-row flex gap-4 mb-4 phone:grid phone:grid-cols-[repeat(2,minmax(0,1fr))] phone:gap-2 phone-landscape:grid-cols-[repeat(4,minmax(0,1fr))]";
const CARD = "card stat-card flex-1 flex flex-col gap-[4px]";

/** A phone's card opens its status's listings: a chevron says so. */
const LINK_CARD = `${CARD} relative text-inherit no-underline [-webkit-tap-highlight-color:transparent] active:bg-[color-mix(in_srgb,var(--color-text)_7%,var(--color-surface))] after:absolute after:top-[18px] after:right-[16px] after:w-[7px] after:h-[7px] after:[border-top:2px_solid_color-mix(in_srgb,var(--color-text)_35%,transparent)] after:[border-right:2px_solid_color-mix(in_srgb,var(--color-text)_35%,transparent)] after:[transform:rotate(45deg)]`;

export function DashboardPage() {
  return proto("home") ? <Today /> : <Dashboard />;
}

function Dashboard() {
  const navigate = useNavigate();
  const read = useData({ ...listingsQuery, meta: { refresh: "page" } });
  const listings = read.data ?? null;
  const status = read.error ? "failed to load listings" : "";
  const isPhone = useIsPhone();
  const orders = useOrderList();
  usePageUsable(listings !== null);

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
      <PageHead
        title="Dashboard"
        actions={
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => navigate("/listings/new")}
          >
            + New listing
          </button>
        }
      />

      <TurnOnCard />
      <IntakeAlert list={orders.list} onSynced={orders.setList} />
      <PinterestDashboardCard />

      {listings !== null && (
        <div className={ROW}>
          {CARDS.map((card) => {
            const body = (
              <>
                <span className="eyebrow">{STATUS_LABELS[card.status]}</span>
                <span className="font-heading text-[34px]">{counts(card.status)}</span>
                <span className="text-sm text-ink-soft">{card.caption}</span>
              </>
            );
            return isPhone ? (
              <Link key={card.status} className={LINK_CARD} to={`/listings?status=${card.status}`}>
                {body}
              </Link>
            ) : (
              <div key={card.status} className={CARD}>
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
