// The pick, made to work: tap, swipe, act and undo. Nothing here reaches a server, Etsy or Printify.
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { ListMagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/ListMagnifyingGlass";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import type { OrderRow } from "../../../src/api/orders";
import { type FilterGroup, optionsOf } from "../../../src/components/filterTokens";
import { Chip } from "../../../src/components/ui/Chip";
import { orderActions } from "../../../src/pages/orders/orderSwipe";
import { PhoneSheet } from "../../../src/phone/PhoneSheet";
import { SwipeReveal, type SwipeAction } from "../../../src/phone/SwipeReveal";
import { day, ORDERS, shortDay } from "./_fixtures";
import { byUrgency, GROUPS, moodOf } from "./_parts";
import { PhoneShell } from "./_shell";
import { card, LOOK } from "./l-settled";
import "./_prototype.css";

export const meta = {
  title: "L · Clickable prototype",
  viewport: "mobile",
  description: "The pick without its status tabs: one button opens search and the filters. Swipes, order taps and undo work. The order page and the message are stand-ins.",
};

/** A step the seller can take, and the order once it's taken. */
type Move = { label: string; said: string; after: OrderRow };

/** The order with its chain at stage `name`; everything before it done. */
function at(row: OrderRow, name: string, change: Partial<OrderRow>): OrderRow {
  const to = row.stages.findIndex((stage) => stage.name === name);
  return {
    ...row,
    tone: "neutral",
    group: "waiting",
    stages: row.stages.map((stage, i) => ({ ...stage, state: i < to ? "done" : i === to ? "now" : "todo" })),
    next_step: { ...row.next_step, kind: "standing", primary: null, message: null },
    ...change,
  };
}

/** What each order's step leads to, in the words the app uses for the status after it. */
function movesOf(row: OrderRow): Move[] {
  const name = row.buyer_first_name;
  if (row.group !== "needs_you") return [];
  if (row.ship_by_risk)
    return [{
      label: "I've extended it on Etsy",
      said: "Ship-by date extended",
      after: at(row, "Shipped", { label: "Waiting to ship", ship_by: day(4), ship_by_risk: null }),
    }];
  switch (row.next_step.kind) {
    case "reply":
      return [
        {
          label: "They're happy",
          said: `${name} is happy`,
          after: at(row, "Review", { label: "Happy", tone: "ok", group: "done", next: `${name} is happy` }),
        },
        {
          label: "Not happy",
          said: `${name}'s order closed`,
          after: at(row, "Review", { label: "Closed", group: "done", next: `${name}'s reply isn't happy` }),
        },
      ];
    case "printify_approval":
      return [{ label: "Approve in Printify", said: "Approved in Printify", after: at(row, "Shipped", { label: "Waiting to ship", next: "" }) }];
    case "custom":
      return [{
        label: "Send the proof",
        said: `Proof sent to ${name}`,
        after: at(row, "Buyer approval", { label: "Proof sent", next: `Waiting for ${name} to reply` }),
      }];
    default:
      return row.label === "Send check-in"
        ? [{ label: "Send check-in", said: `Check-in sent to ${name}`, after: at(row, "Check-in", { label: "Waiting for a reply", next: `Check-in sent ${shortDay(0)}` }) }]
        : [{ label: "Send shipped note", said: `Shipped note sent to ${name}`, after: at(row, "Delivered", { label: "On the way" }) }];
  }
}

/** The swipe is the app's own, for touch only. Here a mouse drags like a finger. */
function useMouseAsFinger() {
  useEffect(() => {
    const kinds = ["pointerdown", "pointermove", "pointerup", "pointercancel"] as const;
    const pass = (event: PointerEvent) => {
      if (!event.isTrusted || event.pointerType !== "mouse" || !(event.target instanceof Element)) return;
      if (!event.target.closest(".olr-list")) return;
      event.stopImmediatePropagation();
      const { clientX, clientY, pointerId, button, buttons } = event;
      event.target.dispatchEvent(
        new PointerEvent(event.type, { clientX, clientY, pointerId, button, buttons, pointerType: "touch", isPrimary: true, bubbles: true, cancelable: true }),
      );
    };
    kinds.forEach((kind) => window.addEventListener(kind, pass, true));
    return () => kinds.forEach((kind) => window.removeEventListener(kind, pass, true));
  }, []);
}

/** Stands in for the order page, which this redesign leaves alone. */
function OrderStandIn({ row, onMove, onBack }: { row: OrderRow; onMove: (move: Move) => void; onBack: () => void }) {
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus({ preventScroll: true }), []);
  const moves = movesOf(row);
  return (
    <section
      className="olp-order"
      role="dialog"
      aria-modal="true"
      aria-label={`Order ${row.receipt}`}
      onKeyDown={(event) => event.key === "Escape" && onBack()}
    >
      <header className="olp-order__bar">
        <button ref={back} type="button" className="olr-round" aria-label="Back to orders" onClick={onBack}>
          <ArrowLeftIcon weight="bold" />
        </button>
        <h2>#{row.receipt}</h2>
      </header>
      <article className={`olr-card olr-card--${moodOf(row)}${row.ship_by_risk ? " olr-card--late" : ""}`}>{card(row)}</article>
      {moves.map((move, i) => (
        <button key={move.label} type="button" className={i === 0 ? "olp-go" : "olp-go olp-go--second"} onClick={() => onMove(move)}>
          {move.label}
        </button>
      ))}
      <p className="olp-note">
        This page is a stand-in. The app's own order page would open here.
        {moves.length > 0 && " The button only moves the sample order on."}
      </p>
    </section>
  );
}

const STATUS = Object.fromEntries(GROUPS.filter(([key]) => key !== "all"));
const TYPES = { custom: "Custom", regular: "Regular" };
const typeOf = (row: OrderRow) => (row.custom ? "custom" : "regular");

function matches(row: OrderRow, query: string): boolean {
  const needle = query.trim().toLowerCase();
  return [String(row.receipt), row.people.buyer, row.people.recipient, row.listing].some((text) => text.toLowerCase().includes(needle));
}

/** The app's search and its three filters, starting on what needs the seller, while anything does.
 * Unlike the app, a search looks through every status until one is picked. */
function useFind(orders: OrderRow[]) {
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const custom = orders.filter((row) => row.custom);
  const names = Array.from(new Set(custom.map((row) => row.listing))).sort();
  const filter = (key: string, title: string, items: OrderRow[], of: (row: OrderRow) => string, labels: Record<string, string>, fallback = "all"): FilterGroup => {
    const value = chosen[key] ?? fallback;
    return {
      key,
      title,
      value,
      options: optionsOf(items, of, labels, value),
      onChange: (to) => setChosen(({ [key]: _was, ...rest }) => (to === fallback ? rest : { ...rest, [key]: to })),
    };
  };
  const needed = query.trim() === "" && orders.some((row) => row.group === "needs_you");
  const status = filter("status", "Status", orders, (row) => row.group, STATUS, needed ? "needs_you" : "all");
  const type = filter("type", "Type", orders, typeOf, TYPES);
  const listing = filter("listing", "Custom listing", custom, (row) => row.listing, Object.fromEntries(names.map((name) => [name, name])));
  const shown = orders.filter(
    (row) =>
      matches(row, query) &&
      (status.value === "all" || row.group === status.value) &&
      (type.value === "all" || typeOf(row) === type.value) &&
      (listing.value === "all" || (row.custom && row.listing === listing.value)),
  );
  return {
    query,
    setQuery,
    groups: [status, type, listing],
    shown: shown.sort(byUrgency),
    on: query.trim() !== "" || [status, type, listing].some(({ value }) => value !== "all"),
    clear: () => { setQuery(""); setChosen({}); },
  };
}

type Find = ReturnType<typeof useFind>;

/** Search over the app's filter choices, in the app's own sheet. The list behind follows along. */
function FindSheet({ find, total, onClose }: { find: Find; total: number; onClose: () => void }) {
  return (
    <PhoneSheet title="Find orders" onClose={onClose}>
      <form className="olp-search" role="search" onSubmit={(event) => { event.preventDefault(); onClose(); }}>
        <MagnifyingGlassIcon weight="bold" aria-hidden="true" />
        <input
          type="search"
          enterKeyHint="search"
          aria-label="Search orders"
          placeholder="Order, buyer or item"
          value={find.query}
          onChange={(event) => find.setQuery(event.target.value)}
        />
      </form>
      <p className="olp-found" role="status">
        {find.shown.length === 0 ? "No orders match" : `Showing ${find.shown.length} of ${total} orders`}
      </p>
      <div className="flex flex-col gap-4 pb-2">
        {find.groups.map((group) => (
          <div key={group.key} className="flex flex-col gap-2">
            <span className="eyebrow">{group.title}</span>
            <div className="chips" role="radiogroup" aria-label={group.title}>
              {[{ value: "all", label: "Any", count: total }, ...group.options].map((option) => (
                <Chip key={option.value} role="radio" on={group.value === option.value} onClick={() => group.onChange(option.value)}>
                  {option.label} <span className="font-normal opacity-70">{option.count}</span>
                </Chip>
              ))}
            </div>
          </div>
        ))}
      </div>
    </PhoneSheet>
  );
}

/** What narrows the list besides its status, each a tap from gone. */
function Narrowed({ find }: { find: Find }) {
  const on = find.groups.filter(({ key, value }) => key !== "status" && value !== "all");
  if (on.length === 0 && find.query.trim() === "") return null;
  return (
    <div className="chips olp-narrowed">
      {find.query.trim() !== "" && <Chip on onRemove={() => find.setQuery("")} removeLabel="Clear the search">“{find.query.trim()}”</Chip>}
      {on.map((group) => {
        const name = group.options.find(({ value }) => value === group.value)?.label ?? group.value;
        return <Chip key={group.key} on onRemove={() => group.onChange("all")} removeLabel={`Remove ${name}`}>{name}</Chip>;
      })}
    </div>
  );
}

type Toast = { text: string; undo?: () => void };

export default function Frame() {
  useMouseAsFinger();
  const [orders, setOrders] = useState(ORDERS);
  const find = useFind(orders);
  const [finding, setFinding] = useState(false);
  const [view, setView] = useState<"orders" | "follow-ups">("orders");
  const [opened, setOpened] = useState<number | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [sync, setSync] = useState<"old" | "busy" | "new">("old");

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.undo ? 6000 : 3000);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (sync !== "busy") return;
    const timer = setTimeout(() => setSync("new"), 1100);
    return () => clearTimeout(timer);
  }, [sync]);

  const take = (row: OrderRow, move: Move) => {
    const put = (to: OrderRow) => setOrders((all) => all.map((each) => (each.receipt === row.receipt ? to : each)));
    put(move.after);
    setOpened(null);
    setToast({ text: move.said, undo: () => { put(row); setToast(null); } });
  };
  /** The app's own swipe buttons. A reply is read there and then; the rest open the order. */
  const swipes = (row: OrderRow): SwipeAction[] => {
    const open = () => setOpened(row.receipt);
    const idle = { run: () => {}, open, review: open, notify: () => {} };
    return orderActions(row, idle).map(({ href: _href, newTab: _newTab, ...action }) => {
      const move = row.next_step.kind === "reply" && movesOf(row).find(({ label }) => label === action.label);
      return { ...action, onPress: move ? () => take(row, move) : open };
    });
  };

  const rows = find.shown;
  const order = orders.find((row) => row.receipt === opened);
  const tabBar = (event: MouseEvent) => {
    const tab = event.target instanceof Element && event.target.closest(".nav-item");
    if (tab && tab.textContent !== "Orders") setToast({ text: `${tab.textContent} isn't part of this prototype` });
  };

  return (
    <div onClick={tabBar}>
      <PhoneShell>
        <div className={`olr olp olr--${LOOK}`}>
          <div inert={order !== undefined}>
            <header className="olr-bar">
              <div className="olr-pair" role="tablist" aria-label="Orders">
                <h1>
                  <button type="button" className="olr-title" role="tab" aria-selected={view === "orders"} onClick={() => setView("orders")}>Orders</button>
                </h1>
                <button type="button" className="olr-title" role="tab" aria-selected={view === "follow-ups"} aria-label="Follow-up messages" onClick={() => setView("follow-ups")}>Follow-ups</button>
              </div>
              {view === "orders" && (
                <button type="button" className={find.on ? "olr-round olp-find olp-find--on" : "olr-round olp-find"} aria-label={find.on ? "Search and filter orders, on" : "Search and filter orders"} aria-haspopup="dialog" aria-expanded={finding} onClick={() => setFinding(true)}>
                  <ListMagnifyingGlassIcon weight="bold" />
                </button>
              )}
              <button type="button" className={sync === "busy" ? "olr-round olr-round--aged olp-busy" : "olr-round olr-round--aged"} aria-label="Sync orders" disabled={sync === "busy"} onClick={() => setSync("busy")}>
                <ArrowsClockwiseIcon weight="bold" /> <span>{{ old: "14m ago", busy: "Syncing", new: "Just now" }[sync]}</span>
              </button>
            </header>
            {view === "follow-ups" ? (
              <p className="olp-empty">Follow-up messages stay as they are in the app today, so they aren't in this prototype.</p>
            ) : (
              <>
                <Narrowed find={find} />
                {rows.length === 0 && (
                  <div className="olp-empty">
                    <p>No orders match.</p>
                    <button type="button" className="olp-go olp-go--second" onClick={find.clear}>Clear search and filters</button>
                  </div>
                )}
                <ul className="olr-list" aria-label="Orders">
                  {rows.map((row, i) => (
                    <li key={row.receipt}>
                      {row.group !== rows[i - 1]?.group && (
                        <h2 className="olr-section">{STATUS[row.group]} <b>{rows.filter(({ group }) => group === row.group).length}</b></h2>
                      )}
                      <SwipeReveal key={row.label} actions={swipes(row)}>
                        <article
                          className={`olr-card olr-card--${moodOf(row)}${row.ship_by_risk ? " olr-card--late" : ""}`}
                          role="button"
                          tabIndex={0}
                          aria-label={`${row.people.buyer}: ${row.label}`}
                          onClick={() => setOpened(row.receipt)}
                          onKeyDown={(event) => event.key === "Enter" && setOpened(row.receipt)}
                        >
                          {card(row)}
                        </article>
                      </SwipeReveal>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
          {finding && <FindSheet find={find} total={orders.length} onClose={() => setFinding(false)} />}
          {order && <OrderStandIn row={order} onMove={(move) => take(order, move)} onBack={() => setOpened(null)} />}
          <div className="olp-toasts" role="status">
            {toast && (
              <div className="olp-toast">
                {toast.text}
                {toast.undo && <button type="button" onClick={toast.undo}>Undo</button>}
              </div>
            )}
          </div>
        </div>
      </PhoneShell>
    </div>
  );
}
