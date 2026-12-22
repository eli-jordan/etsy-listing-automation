import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { StorefrontIcon } from "@phosphor-icons/react/dist/csr/Storefront";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { TShirtIcon } from "@phosphor-icons/react/dist/csr/TShirt";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { listingDesignThumbnailUrl } from "../api/listings";
import { etsyListingUrl, printifyProductUrl } from "../components/openOn";
import { STATUS_LABELS } from "../components/StatusTag";
import type { FilterGroup } from "../components/filterTokens";
import { listingActions } from "../pages/listings/ListingCard";
import { deleteLabel, type Gesture } from "../pages/listingLifecycle";
import { SwipeReveal } from "../phone/SwipeReveal";
import { useIsPhone } from "../phone/usePhone";
import type { ListingSummary } from "../types";
import { Hero } from "./hero";
import { pretty } from "./names";

type OnGesture = (row: ListingSummary, gesture: Gesture) => void;
const NEXT = { add: "New on Etsy", edit: "Updates Etsy", remove: "Comes off Etsy" } as const;

function Art({ row }: { row: ListingSummary }) {
  return (
    <i className={row.design_backdrop === "light" ? "px-lart is-light" : "px-lart"}>
      {row.design !== null && (
        <img
          src={listingDesignThumbnailUrl(row.design, row.design_version)}
          alt=""
          loading="lazy"
          decoding="async"
        />
      )}
    </i>
  );
}

function Issues({ row }: { row: ListingSummary }) {
  const { block, warn } = row.issue_counts;
  if (block > 0) return <em className="is-bad">{block} to fix</em>;
  return warn > 0 ? <em>{warn === 1 ? "1 warning" : `${warn} warnings`}</em> : null;
}

const Status = ({ row }: { row: ListingSummary }) => (
  <span className={`px-stat px-stat--${row.status}`}>{STATUS_LABELS[row.status]}</span>
);

/** One status a tap, with its count, where the filter button hid them. */
export function StatusTabs({ group, total }: { group: FilterGroup | undefined; total: number }) {
  if (!group) return null;
  return (
    <div className="px-tabs" role="radiogroup" aria-label="Status">
      {[{ value: "all", label: "All", count: total }, ...group.options].map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={group.value === option.value}
          onClick={() => group.onChange(option.value)}
        >
          {option.label} <span>{option.count}</span>
        </button>
      ))}
    </div>
  );
}

/** The listings as a tighter list in their collections, with a look at the one pointed at. */
export function ListingList({ rows, onGesture }: { rows: ListingSummary[]; onGesture: OnGesture }) {
  const phone = useIsPhone();
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set());
  const [peek, setPeek] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const look = (name: string, wait = 70) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setPeek(name), wait);
  };
  const groups = new Map<string, ListingSummary[]>();
  for (const row of rows) {
    const key = row.section ?? "No section";
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const usual = mostCommon(rows.map((row) => row.garment_profile));
  const shown = rows.find((row) => row.name === peek) ?? rows[0];
  const arrows = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const links = [...e.currentTarget.querySelectorAll<HTMLElement>(".px-row>a")];
    const at = links.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    links[Math.max(0, at + (e.key === "ArrowDown" ? 1 : -1))]?.focus();
  };
  const toggle = (name: string) =>
    setShut((was) => {
      const next = new Set(was);
      if (!next.delete(name)) next.add(name);
      return next;
    });
  return (
    <div className={phone ? "px-list px-list--phone" : "px-list"}>
      <div onKeyDown={arrows}>
        {[...groups]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([name, list]) => (
            <section key={name}>
              <h2>
                <button type="button" aria-expanded={!shut.has(name)} onClick={() => toggle(name)}>
                  <CaretDownIcon weight="bold" /> {name} <span>{list.length}</span>
                </button>
              </h2>
              {!shut.has(name) &&
                list.map((row) => {
                  const line = (
                    <div
                      key={row.name}
                      className={!phone && row === shown ? "px-row is-on" : "px-row"}
                      onMouseEnter={phone ? undefined : () => look(row.name)}
                    >
                      <Link
                        to={`/listings/${encodeURIComponent(row.name)}`}
                        draggable={false}
                        onFocus={() => look(row.name, 0)}
                      >
                        <Art row={row} />
                        <span className="px-row__name" title={row.name}>
                          <b>{pretty(row.name)}</b>
                          {row.kind === "custom" && <small>Custom</small>}
                          {row.garment_profile !== usual && <small>{row.garment_profile}</small>}
                          {phone && (
                            <span className="px-row__sub">
                              <Status row={row} />
                              {row.colour_count} colours <Issues row={row} />
                            </span>
                          )}
                        </span>
                        {!phone && (
                          <>
                            <Issues row={row} />
                            <span className="px-row__n">{row.colour_count} colours</span>
                            <Status row={row} />
                          </>
                        )}
                      </Link>
                      {!phone && <RowActions row={row} onGesture={onGesture} />}
                    </div>
                  );
                  return phone ? (
                    <SwipeReveal key={row.name} actions={listingActions(row, onGesture)}>
                      {line}
                    </SwipeReveal>
                  ) : (
                    line
                  );
                })}
            </section>
          ))}
      </div>
      {!phone && shown && (
        <aside aria-label="Quick look">
          <Hero key={shown.name} row={shown} size="editor" eager />
          <b>{pretty(shown.name)}</b>
          <p>
            {STATUS_LABELS[shown.status]} · {shown.colour_count} colours
            {shown.deploy && <> · {NEXT[shown.deploy]} on the next deploy</>}
          </p>
        </aside>
      )}
    </div>
  );
}

function RowActions({ row, onGesture }: { row: ListingSummary; onGesture: OnGesture }) {
  return (
    <span className="px-row__acts">
      {row.etsy_listing_id != null && (
        <a
          href={etsyListingUrl(row.etsy_listing_id)}
          target="_blank"
          rel="noreferrer"
          title="Open in Etsy"
        >
          <StorefrontIcon weight="bold" />
        </a>
      )}
      {row.printify_product_id != null && (
        <a
          href={printifyProductUrl(row.printify_product_id)}
          target="_blank"
          rel="noreferrer"
          title="Open in Printify"
        >
          <TShirtIcon weight="bold" />
        </a>
      )}
      {row.gestures.includes("delete") && (
        <button
          type="button"
          title={deleteLabel(row)}
          aria-label={`${deleteLabel(row)} ${row.name}`}
          onClick={() => onGesture(row, "delete")}
        >
          <TrashIcon weight="bold" />
        </button>
      )}
    </span>
  );
}

function mostCommon(all: string[]): string | undefined {
  const n = new Map<string, number>();
  for (const one of all) n.set(one, (n.get(one) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
}
