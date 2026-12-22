import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { orderImageUrl } from "../api/orders";
import { orderPageQuery } from "../api/queries";
import { useNow } from "../hooks/useNow";
import { relativeDay } from "../pages/orders/orderText";
import { useOrderList } from "../pages/orders/useOrderList";
import { useIsPhone } from "../phone/usePhone";
import { queryClient } from "../shell/query";

/** Where this order sits among the ones that need the seller, with the next a key away. */
export function OrderQueue({ receipt }: { receipt: number }) {
  const navigate = useNavigate();
  const phone = useIsPhone();
  const now = useNow();
  const rows = (useOrderList({ page: false }).list?.orders ?? [])
    .filter((r) => r.group === "needs_you")
    .sort((a, b) => (a.ship_by ?? "9").localeCompare(b.ship_by ?? "9"));
  const at = rows.findIndex((r) => r.receipt === receipt);
  const prev = rows[at - 1];
  const next = rows[at + 1];
  useEffect(() => {
    for (const row of [prev, next])
      if (row)
        void queryClient.prefetchQuery({ ...orderPageQuery(row.receipt), staleTime: 30_000 });
  }, [prev, next]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        (e.target as Element).closest("input,textarea,select,[role=dialog]") ||
        e.metaKey ||
        e.ctrlKey
      )
        return;
      if (e.key === "j" && next) void navigate(`/orders/${next.receipt}`);
      if (e.key === "k" && prev) void navigate(`/orders/${prev.receipt}`);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [navigate, next, prev]);
  if (at < 0) return null;
  if (phone)
    return next ? (
      <Link className="px-nextpill" to={`/orders/${next.receipt}`}>
        {next.photo && <img src={orderImageUrl(next.receipt, next.photo, "thumbnail")} alt="" />}
        <span>
          <small>
            {at + 1} of {rows.length} · next
          </small>
          {next.buyer_first_name}
        </span>
        <CaretRightIcon weight="bold" />
      </Link>
    ) : null;
  return (
    <nav className="px-queue" aria-label="Orders that need you">
      <b>
        {at + 1} of {rows.length} need you
      </b>
      <ol>
        {rows.map((row) => (
          <li key={row.receipt}>
            <Link
              to={`/orders/${row.receipt}`}
              aria-current={row.receipt === receipt ? "page" : undefined}
              title={row.next_step.title}
            >
              {row.photo ? (
                <img src={orderImageUrl(row.receipt, row.photo, "thumbnail")} alt="" />
              ) : (
                <span className="px-job__blank">{row.buyer_first_name?.[0]}</span>
              )}
              <span>
                {row.buyer_first_name}
                {row.ship_by && <small>{relativeDay(row.ship_by, now).toLowerCase()}</small>}
              </span>
            </Link>
          </li>
        ))}
      </ol>
      <span className="px-queue__keys">
        <button
          type="button"
          disabled={!prev}
          onClick={() => prev && navigate(`/orders/${prev.receipt}`)}
        >
          <CaretLeftIcon weight="bold" /> <kbd>K</kbd>
        </button>
        <button
          type="button"
          disabled={!next}
          onClick={() => next && navigate(`/orders/${next.receipt}`)}
        >
          <kbd>J</kbd> <CaretRightIcon weight="bold" />
        </button>
      </span>
    </nav>
  );
}
