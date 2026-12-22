import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { DotsThreeIcon } from "@phosphor-icons/react/dist/csr/DotsThree";
import { useState } from "react";
import { Link } from "react-router-dom";
import { StatusTag } from "../components/StatusTag";
import type { ListingSummary } from "../types";
import { Hero } from "./hero";
import { collection, pretty } from "./names";

/** The listings as pictures, grouped by collection. */
export function Library({ rows }: { rows: ListingSummary[] }) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const groups = new Map<string, ListingSummary[]>();
  for (const row of rows) {
    const key = collection(row.name);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const toggle = (name: string) =>
    setPicked((was) => {
      const next = new Set(was);
      if (!next.delete(name)) next.add(name);
      return next;
    });
  return (
    <div className="px-lib">
      <nav className="px-jump" aria-label="Collections">
        {[...groups].map(([name, list]) => (
          <a key={name} href={`#c-${name}`}>
            {name} <span>{list.length}</span>
          </a>
        ))}
      </nav>
      {[...groups].map(([name, list], at) => (
        <section key={name} id={`c-${name}`}>
          <h2>
            {name} <span>{list.length}</span>
          </h2>
          <div className="px-grid">
            {list.map((row) => (
              <article
                key={row.name}
                className={picked.has(row.name) ? "px-tile is-on" : "px-tile"}
              >
                <Link to={`/listings/${encodeURIComponent(row.name)}`} viewTransition>
                  <Hero row={row} eager={at === 0} />
                  <b>{pretty(row.name)}</b>
                  <span className="px-tile__meta">
                    {row.colour_count} {row.colour_count === 1 ? "colour" : "colours"}
                    {row.issue_counts.block > 0 && <em>{row.issue_counts.block} to fix</em>}
                  </span>
                </Link>
                <StatusTag status={row.status} />
                <button
                  type="button"
                  className="px-tile__pick"
                  aria-label={`Select ${row.name}`}
                  aria-pressed={picked.has(row.name)}
                  onClick={() => toggle(row.name)}
                >
                  <CheckIcon weight="bold" />
                </button>
                <button type="button" className="px-tile__more" aria-label={`More for ${row.name}`}>
                  <DotsThreeIcon weight="bold" />
                </button>
              </article>
            ))}
          </div>
        </section>
      ))}
      {picked.size > 0 && (
        <div className="px-bulk" role="toolbar" aria-label="Selected listings">
          <b>{picked.size} selected</b>
          <button type="button">Deploy</button>
          <button type="button">Move to section</button>
          <button type="button">Change price</button>
          <button type="button">Delete</button>
          <button type="button" onClick={() => setPicked(new Set())}>
            Clear
          </button>
        </div>
      )}
    </div>
  );
}
