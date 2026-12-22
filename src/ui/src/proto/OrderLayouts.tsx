/* eslint-disable react-refresh/only-export-components, sonarjs/no-nested-conditional -- throwaway prototype, never merged */
import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { type ReactNode, useEffect } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { orderImageUrl } from "../api/orders";
import { orderPageQuery } from "../api/queries";
import { BackLink } from "../components/ui/PageHead";
import { useNow } from "../hooks/useNow";
import { relativeDay } from "../pages/orders/orderText";
import { useOrderList } from "../pages/orders/useOrderList";
import { queryClient } from "../shell/query";
import { proto } from "./flags";

/** Round two: three desktop layouts that let the seller go from order to order. */
export const layout = (["qa", "qb", "qc", "qd"] as const).find((id) => proto(id)) ?? null;
if (layout === "qc") document.documentElement.dataset.rail = "icons";

/** The orders that need the seller, soonest ship-by first, and this one's neighbours. */
function useQueue(receipt: number) {
  const rows = (useOrderList({ page: false }).list?.orders ?? [])
    .filter((r) => r.group === "needs_you")
    .sort((a, b) => (a.ship_by ?? "9").localeCompare(b.ship_by ?? "9"));
  const at = rows.findIndex((r) => r.receipt === receipt);
  return { rows, at, prev: rows[at - 1], next: rows[at + 1] };
}
type Row = ReturnType<typeof useQueue>["rows"][number];

/** J and K, and the neighbours loaded ahead. */
function useSteps(receipt: number) {
  const queue = useQueue(receipt);
  const { prev, next } = queue;
  const navigate = useNavigate();
  useEffect(() => {
    for (const row of [prev, next])
      if (row)
        void queryClient.prefetchQuery({ ...orderPageQuery(row.receipt), staleTime: 30_000 });
    const key = (e: KeyboardEvent) => {
      if ((e.target as Element).closest("input,textarea,select,[role=dialog]")) return;
      if (e.metaKey || e.ctrlKey) return;
      const to = e.key === "j" ? next : e.key === "k" ? prev : undefined;
      if (to) void navigate(`/orders/${to.receipt}`);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [navigate, next, prev]);
  return queue;
}

function Face({ row }: { row: Row }) {
  return row.photo ? (
    <img src={orderImageUrl(row.receipt, row.photo, "thumbnail")} alt="" />
  ) : (
    <i>{row.buyer_first_name?.[0]}</i>
  );
}

function Due({ row }: { row: Row }) {
  const now = useNow();
  return row.ship_by ? <>{relativeDay(row.ship_by, now).toLowerCase()}</> : null;
}

/** Layout A: in the line the Orders link already has. */
export function QueueLine({ receipt }: { receipt: number }) {
  const { rows, at, prev, next } = useSteps(receipt);
  return (
    <div className="px-qline">
      <BackLink crumb={{ label: "Orders", to: "/orders" }} />
      {at >= 0 && (
        <nav aria-label="Orders that need you">
          <ol>
            {rows.map((row) => (
              <li key={row.receipt}>
                <Link
                  to={`/orders/${row.receipt}`}
                  aria-current={row.receipt === receipt ? "page" : undefined}
                  title={`${row.next_step.title}`}
                >
                  <Face row={row} />
                  {row.buyer_first_name}
                </Link>
              </li>
            ))}
          </ol>
          <Step to={prev} side="prev" />
          <Step to={next} side="next" />
        </nav>
      )}
    </div>
  );
}

function Step({ to, side }: { to: Row | undefined; side: "prev" | "next" }) {
  const icon = side === "prev" ? <CaretLeftIcon weight="bold" /> : <CaretRightIcon weight="bold" />;
  const key = <kbd>{side === "prev" ? "K" : "J"}</kbd>;
  if (!to)
    return (
      <span className="px-step is-off">
        {side === "prev" ? (
          <>
            {icon}
            {key}
          </>
        ) : (
          <>
            {key}
            {icon}
          </>
        )}
      </span>
    );
  return (
    <Link
      className="px-step"
      to={`/orders/${to.receipt}`}
      aria-label={`${side === "prev" ? "Previous" : "Next"}: ${to.buyer_first_name}`}
    >
      {side === "prev" ? (
        <>
          {icon}
          {key}
        </>
      ) : (
        <>
          {key}
          {icon}
        </>
      )}
    </Link>
  );
}

/** Layouts B and C: a list down the side. */
function QueueList({ receipt, full = false }: { receipt: number; full?: boolean }) {
  const { rows } = useSteps(receipt);
  return (
    <ol className={full ? "px-qlist px-qlist--full" : "px-qlist"} aria-label="Orders that need you">
      {rows.map((row) => (
        <li key={row.receipt}>
          <Link
            to={`/orders/${row.receipt}`}
            aria-current={row.receipt === receipt ? "page" : undefined}
          >
            <Face row={row} />
            <span>
              <b>{row.buyer_first_name}</b>
              <small>{row.label}</small>
              {full && row.ship_by && (
                <small>
                  Ships <Due row={row} />
                </small>
              )}
            </span>
            {!full && (
              <em>
                <Due row={row} />
              </em>
            )}
          </Link>
        </li>
      ))}
    </ol>
  );
}

/** Layout B: under Orders in the sidebar, while an order is open. */
export function SidebarQueue() {
  const receipt = Number(useParams().receipt ?? location.pathname.split("/")[2]);
  return layout === "qb" && location.pathname.startsWith("/orders/") ? (
    <QueueList receipt={receipt} />
  ) : null;
}

export interface Parts {
  receipt: number;
  head: ReactNode;
  sides: ReactNode;
  stages: ReactNode;
  next: ReactNode;
  left: ReactNode;
  timeline: ReactNode;
}

export function OrderLayout({ receipt, head, sides, stages, next, left, timeline }: Parts) {
  if (layout === "qa")
    return (
      <div className="px-ord px-ord--a">
        <QueueLine receipt={receipt} />
        <div className="px-ord__head">{head}</div>
        <div className="px-ord__facts">
          {sides}
          {stages}
        </div>
        <div className="px-ord__two">
          <div className="px-ord__scroll">{left}</div>
          <aside>
            {next}
            {timeline}
          </aside>
        </div>
      </div>
    );
  if (layout === "qd")
    return (
      <div className="px-ord px-ord--b px-ord--d">
        <div className="px-ord__left">
          <div className="px-ord__scroll">
            <div className="px-ord__head">{head}</div>
            {sides}
            {stages}
            {left}
          </div>
        </div>
        <aside>
          {next}
          {timeline}
        </aside>
      </div>
    );
  if (layout === "qb")
    return (
      <div className="px-ord px-ord--b">
        <div className="px-ord__scroll">
          <div className="px-ord__head">{head}</div>
          {sides}
          {stages}
          {left}
        </div>
        <aside>
          {next}
          {timeline}
        </aside>
      </div>
    );
  return (
    <div className="px-ord px-ord--c">
      <nav aria-label="Orders">
        <BackLink crumb={{ label: "All orders", to: "/orders" }} />
        <h2>Needs you</h2>
        <QueueList receipt={receipt} full />
      </nav>
      <div className="px-ord__scroll">
        <div className="px-ord__head">{head}</div>
        {sides}
        {stages}
        {next}
        {left}
      </div>
      <aside>{timeline}</aside>
    </div>
  );
}
