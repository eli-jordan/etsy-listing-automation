/* eslint-disable react-hooks/refs, sonarjs/no-nested-conditional -- throwaway prototype, never merged */
import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { orderImageUrl, type OrderRow } from "../api/orders";
import { orderPageQuery } from "../api/queries";
import { useNow } from "../hooks/useNow";
import { relativeDay } from "../pages/orders/orderText";
import { useOrderList } from "../pages/orders/useOrderList";
import { queryClient } from "../shell/query";

/** The people who need the seller, and who is either side of this order. An order dealt with here
 * leaves the list, so its place is remembered: next is whoever moved up into it. */
function useQueue(receipt: number) {
  const list = useOrderList({ page: false }).list?.orders ?? [];
  const rows = list
    .filter((r) => r.group === "needs_you")
    .sort((a, b) => (a.ship_by ?? "9").localeCompare(b.ship_by ?? "9"));
  const at = rows.findIndex((r) => r.receipt === receipt);
  const left = useRef({ receipt, place: 0 });
  useEffect(() => {
    if (at >= 0) left.current = { receipt, place: at };
  });
  const place = left.current.receipt === receipt ? left.current.place : 0;
  return {
    rows,
    at,
    prev: at < 0 ? rows[place - 1] : rows[at - 1],
    next: at < 0 ? (rows[place] ?? rows[0]) : rows[at + 1],
  };
}

function Face({ row }: { row: OrderRow }) {
  return row.photo ? (
    <img src={orderImageUrl(row.receipt, row.photo, "thumbnail")} alt="" />
  ) : (
    <i aria-hidden="true">{row.buyer_first_name?.[0]}</i>
  );
}

function Step({ row, side }: { row: OrderRow | undefined; side: "prev" | "next" }) {
  const caret =
    side === "prev" ? <CaretLeftIcon weight="bold" /> : <CaretRightIcon weight="bold" />;
  if (!row) return <span className={`px-qs__step is-${side} is-off`}>{caret}</span>;
  const said = side === "prev" ? "Previous" : "Next";
  return (
    <Link
      className={`px-qs__step is-${side}`}
      to={`/orders/${row.receipt}`}
      aria-label={`${said}: ${row.buyer_first_name}, ${row.label}`}
      title={side === "prev" ? "Previous (K)" : "Next (J)"}
    >
      {side === "prev" && caret}
      <Face row={row} />
      <span>
        <small>{said}</small>
        {row.buyer_first_name}
      </span>
      {side === "next" && caret}
    </Link>
  );
}

export function QueueStrip({ receipt, phone }: { receipt: number; phone: boolean }) {
  const { rows, at, prev, next } = useQueue(receipt);
  const navigate = useNavigate();
  const now = useNow();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    for (const row of [next, prev])
      if (row)
        void queryClient.prefetchQuery({ ...orderPageQuery(row.receipt), staleTime: 30_000 });
    const key = (e: KeyboardEvent) => {
      if ((e.target as Element).closest("input,textarea,select,[role=dialog]")) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const to = e.key === "j" ? next : e.key === "k" ? prev : undefined;
      if (to) void navigate(`/orders/${to.receipt}`);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [navigate, next, prev]);
  if (!prev && !next && rows.length < 2) return null;
  const count = at >= 0 ? `${at + 1} of ${rows.length}` : `${rows.length} left`;
  if (phone)
    return (
      <nav className="px-qp" aria-label="Orders that need you">
        <Step row={prev} side="prev" />
        <em>{count}</em>
        <Step row={next} side="next" />
      </nav>
    );
  return (
    <nav
      className={open ? "px-qs is-open" : "px-qs"}
      aria-label="Orders that need you"
      onPointerMove={(e) => (e.movementX || e.movementY) && setOpen(true)}
      onPointerLeave={() => setOpen(false)}
    >
      <div className="px-qs__people">
        <ol style={{ "--n": Math.min(rows.length, 6) } as CSSProperties}>
          {rows.map((row) => (
            <li key={row.receipt}>
              <Link
                to={`/orders/${row.receipt}`}
                tabIndex={open ? 0 : -1}
                aria-current={row.receipt === receipt ? "page" : undefined}
              >
                <Face row={row} />
                <b>{row.buyer_first_name}</b>
                <small>{row.label}</small>
                <small>
                  {row.ship_by && `ship ${relativeDay(row.ship_by, now).toLowerCase()}`}
                </small>
              </Link>
            </li>
          ))}
        </ol>
      </div>
      <div className="px-qs__bar">
        <Step row={prev} side="prev" />
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {count}
        </button>
        <Step row={next} side="next" />
      </div>
    </nav>
  );
}
