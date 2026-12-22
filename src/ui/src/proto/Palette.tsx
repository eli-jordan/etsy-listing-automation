/* eslint-disable @typescript-eslint/no-unused-expressions, sonarjs/no-nested-conditional, sonarjs/no-redundant-optional -- throwaway prototype, never merged */
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { apiQuery, $api } from "../api/client";
import { getListing, listingDesignThumbnailUrl } from "../api/listings";
import { orderImageUrl } from "../api/orders";
import { listingsQuery, orderPageQuery, ordersQuery } from "../api/queries";
import { queryClient, useData } from "../shell/query";
import { collection, pretty } from "./names";

interface Hit {
  kind: string;
  label: string;
  hint: string;
  to: string;
  image?: string | undefined;
  dark?: boolean;
}
const PAGES: Hit[] = [
  ["New listing", "/listings/new", "Do"],
  ["New batch from designs", "/batches/new", "Do"],
  ["Review next week's pins", "/pinterest", "Do"],
  ["Dashboard", "/", "Go to"],
  ["Listings", "/listings", "Go to"],
  ["Orders", "/orders", "Go to"],
  ["Batches", "/batches", "Go to"],
  ["Mockup templates", "/templates", "Go to"],
  ["Admin", "/admin", "Go to"],
].map(([label = "", to = "", kind = ""]) => ({ label, to, kind, hint: "" }));

/** The last listings, orders and batches opened, newest first. */
const RECENT = "px-recent";
const recents = (): string[] => JSON.parse(sessionStorage.getItem(RECENT) ?? "[]") as string[];
function useRecents() {
  const { pathname } = useLocation();
  useEffect(() => {
    const [, kind = "", id, ...rest] = pathname.split("/");
    if (
      !["listings", "orders", "batches"].includes(kind) ||
      !id ||
      id === "new" ||
      rest[0] === "deploy"
    )
      return;
    const path = `/${kind}/${id}`;
    sessionStorage.setItem(
      RECENT,
      JSON.stringify([path, ...recents().filter((p) => p !== path)].slice(0, 6)),
    );
  }, [pathname]);
}

/** Loads what the highlighted result shows, so Enter opens it from the cache. */
function warm(to: string) {
  const [, kind, id = ""] = to.split("/");
  if (kind === "orders" && id)
    void queryClient.prefetchQuery({ ...orderPageQuery(Number(id)), staleTime: 30_000 });
  if (kind === "listings" && id && id !== "new") {
    const name = decodeURIComponent(id);
    void queryClient.prefetchQuery({
      queryKey: ["listing-editor", name],
      queryFn: () => getListing(name),
      staleTime: 5_000,
      gcTime: 10_000,
    });
  }
}

function score(text: string, words: string[]): number {
  const at = text.toLowerCase();
  return words.every((w) => at.includes(w)) ? 1 + (at.startsWith(words[0] ?? "") ? 1 : 0) : 0;
}

export function PaletteButton() {
  useRecents();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((was) => !was);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return (
    <>
      <button type="button" className="px-search" onClick={() => setOpen(true)}>
        <MagnifyingGlassIcon weight="bold" /> Search or jump to <kbd>Ctrl K</kbd>
      </button>
      {open && createPortal(<Palette onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function Palette({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const listings = useData(listingsQuery).data ?? [];
  const orders = useData(ordersQuery).data?.orders ?? [];
  const batches = useData(apiQuery($api.queryOptions("get", "/api/batches"))).data ?? [];
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const all: Hit[] = [
    ...orders.map((o) => ({
      kind: "Orders",
      label: `${o.buyer_first_name ?? "Buyer"}: ${o.next_step.title || o.label}`,
      hint: `#${o.receipt}`,
      to: `/orders/${o.receipt}`,
      image: o.photo ? orderImageUrl(o.receipt, o.photo, "thumbnail") : undefined,
    })),
    ...listings.map((l) => ({
      kind: "Listings",
      label: pretty(l.name),
      hint: collection(l.name),
      to: `/listings/${encodeURIComponent(l.name)}`,
      image: l.design ? listingDesignThumbnailUrl(l.design, l.design_version) : undefined,
      dark: l.design_backdrop !== "light",
    })),
    ...batches.map((b) => ({
      kind: "Batches",
      label: b.label ?? "Batch",
      hint: `${b.listings} listings`,
      to: `/batches/${b.id}`,
    })),
    ...PAGES,
  ];
  const here = useLocation().pathname;
  const back = recents()
    .filter((to) => !here.startsWith(to))
    .flatMap((to) => all.find((h) => h.to === to) ?? [])
    .slice(0, 4)
    .map((h) => ({ ...h, kind: "Back to" }));
  const hits = (
    words.length === 0
      ? [
          ...back,
          ...all.filter((h) => h.kind === "Orders" && !back.some((b) => b.to === h.to)).slice(0, 3),
          ...PAGES.slice(0, 3),
        ]
      : all.filter((h) => score(`${h.label} ${h.hint} ${h.kind}`, words) > 0)
  ).slice(0, 9);
  const aimed = hits[at]?.to;
  useEffect(() => {
    if (!aimed) return;
    const timer = setTimeout(() => warm(aimed), 150);
    return () => clearTimeout(timer);
  }, [aimed]);
  const go = (hit: Hit | undefined) => {
    if (!hit) return;
    onClose();
    void navigate(hit.to);
  };
  return (
    <div
      className="px-pal"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="px-pal__box" role="dialog" aria-label="Search">
        <label>
          <MagnifyingGlassIcon weight="bold" />
          <input
            autoFocus
            value={text}
            placeholder="Find a listing, order or batch, or do something…"
            onChange={(e) => (setText(e.target.value), setAt(0))}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown")
                (e.preventDefault(), setAt(Math.min(at + 1, hits.length - 1)));
              if (e.key === "ArrowUp") (e.preventDefault(), setAt(Math.max(at - 1, 0)));
              if (e.key === "Enter") go(hits[at]);
              if (e.key === "Escape") onClose();
            }}
          />
          <kbd>Esc</kbd>
        </label>
        <div ref={list} role="listbox" aria-label="Results">
          {hits.map((hit, i) => (
            <div key={hit.kind + hit.to + hit.label}>
              {hits[i - 1]?.kind !== hit.kind && <h3>{hit.kind}</h3>}
              <button
                type="button"
                role="option"
                aria-selected={i === at}
                onMouseMove={() => setAt(i)}
                onClick={() => go(hit)}
              >
                {hit.image ? (
                  <img className={hit.dark ? "is-dark" : ""} src={hit.image} alt="" />
                ) : (
                  <i aria-hidden="true">→</i>
                )}
                <span>{hit.label}</span>
                <small>{hit.hint}</small>
                {i === at && <kbd>↵</kbd>}
              </button>
            </div>
          ))}
          {hits.length === 0 && <p>Nothing matches “{text}”.</p>}
        </div>
      </div>
    </div>
  );
}
