import "../../../src/phone/index.css";
import { BatchStatusTag } from "../../../src/pages/RecentBatches";
import { Shell } from "./_Shell";
import { STATUS_LABEL, batches, type BatchFixture, type BatchStatus } from "./_fixtures";
import { NEW_BATCH, SCENE, openTarget } from "./_parts";

export const meta = {
  title: "Batches · E · Phone",
  viewport: "mobile",
  description:
    "The approved Batches page on a phone: status chips, one stacked row per batch, + for New batch, Batches in a six-slot tab bar.",
};

const ORDER: BatchStatus[] = ["staging", "drafting", "stopped", "in_review", "complete"];

function sub(b: BatchFixture): string {
  const size = b.kind === "staging" ? `${b.designs} staged` : `${b.listings} listings`;
  return `${b.listingTemplate} · ${size} · ${b.created}`;
}

export default function BatchesPhone() {
  const counts = new Map<BatchStatus, number>();
  for (const b of batches) counts.set(b.status, (counts.get(b.status) ?? 0) + 1);
  const chips = [
    { key: "all", label: "All", count: batches.length },
    ...ORDER.filter((s) => counts.has(s)).map((s) => ({ key: s, label: STATUS_LABEL[s], count: counts.get(s)! })),
  ];
  return (
    <Shell home={`${SCENE}/e-phone`} styled phone>
      {/* Five page links and Admin share the bar in sixths. */}
      <style>{`@media (max-width: 700px) { .sidebar__nav { flex: 5 1 0; } }`}</style>
      <div className="page-head">
        <h1 className="page-head__title">Batches</h1>
        <span className="page-head__meta">{batches.length} shown</span>
      </div>

      <div className="toolbar">
        <input className="input toolbar__search" type="text" placeholder="Search batches…" readOnly />
        <div className="m-chips" role="radiogroup" aria-label="Status">
          {chips.map((chip, i) => (
            <button
              key={chip.key}
              type="button"
              role="radio"
              aria-checked={i === 0}
              className={i === 0 ? "m-chip m-chip--on" : "m-chip"}
            >
              {chip.label}
              <span className="m-chip__count">{chip.count}</span>
            </button>
          ))}
        </div>
      </div>

      <ul className="m-list" aria-label="Batches">
        {batches.map((b) => (
          <li key={b.id} className="m-row">
            <span className="m-row__main m-row__main--stack" data-goto={openTarget(b)}>
              <span className="m-row__text">
                <span className="m-row__top">
                  <span className="m-row__name">{b.label}</span>
                  <BatchStatusTag status={b.status} />
                </span>
                {b.failures > 0 && (
                  <span className="bc-status bc-status--error">
                    <span className="bc-dot bc-dot--error" style={{ marginTop: 5 }} />
                    {b.failures} {b.failures === 1 ? "needs" : "need"} retry
                  </span>
                )}
                <span className="m-row__sub">{sub(b)}</span>
              </span>
            </span>
          </li>
        ))}
      </ul>

      <button type="button" className="m-fab" aria-label="New batch" data-goto={NEW_BATCH}>
        <span aria-hidden="true">+</span>
      </button>
    </Shell>
  );
}
