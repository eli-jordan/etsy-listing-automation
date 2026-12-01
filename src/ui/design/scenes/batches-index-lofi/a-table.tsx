import { Shell } from "./_Shell";
import { batches } from "./_fixtures";
import { ADD, Failures, Meters, NEW_BATCH, SCENE, StatusTag, openTarget } from "./_parts";

export const meta = {
  title: "Batches · A · Table",
  viewport: "laptop",
  description:
    "Wireframe, direction A: one dense table row per batch with briefs/reviewed/live meters, New batch in the header and Add designs on each row.",
};

const FILTERS = ["All 8", "Needs you 3", "Drafting 2", "In review 1", "Complete 3"];

export default function BatchesTable() {
  return (
    <Shell home={`${SCENE}/a-table`}>
      <div className="wf-head">
        <h1>Batches</h1>
        <span className="wf-head__meta">8 batches from 3 listing templates</span>
        <span className="wf-spacer" />
        <button type="button" className="wf-btn wf-btn--primary" data-goto={NEW_BATCH}>
          New batch
        </button>
      </div>

      <div className="wf-chips">
        {FILTERS.map((f, i) => (
          <button key={f} type="button" className={i === 0 ? "wf-chip wf-chip--on" : "wf-chip"}>
            {f}
          </button>
        ))}
        <span className="wf-spacer" />
        <button type="button" className="wf-chip">
          Template: any ▾
        </button>
        <button type="button" className="wf-chip">
          Newest first ▾
        </button>
      </div>

      <table className="wf-table">
        <thead>
          <tr>
            <th>Batch</th>
            <th>Template</th>
            <th>Created</th>
            <th>Listings</th>
            <th style={{ width: 190 }}>Progress</th>
            <th>Status</th>
            <th className="wf-end"> </th>
          </tr>
        </thead>
        <tbody>
          {batches.map((b) => (
            <tr key={b.id} className="wf-tr--link" data-goto={openTarget(b)}>
              <td>
                <button type="button" className="wf-link" data-goto={openTarget(b)}>
                  {b.label}
                </button>
              </td>
              <td className="wf-muted">{b.listingTemplate}</td>
              <td className="wf-muted" style={{ whiteSpace: "nowrap" }}>
                {b.created}
              </td>
              <td>{b.kind === "staging" ? <span className="wf-faint">—</span> : b.listings}</td>
              <td>
                <Meters batch={b} />
              </td>
              <td>
                <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
                  <StatusTag batch={b} />
                  <Failures batch={b} />
                </div>
              </td>
              <td className="wf-end">
                {b.kind === "staging" ? (
                  <button type="button" className="wf-btn wf-btn--small" data-goto={openTarget(b)}>
                    Continue staging
                  </button>
                ) : (
                  <button type="button" className="wf-btn wf-btn--small wf-btn--ghost" data-goto={ADD}>
                    + Add designs
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <p className="wf-small wf-muted" style={{ marginTop: 12 }}>
        Add designs stages up to 25 PNGs at a time and appends them to the batch, using the copy of the listing
        template the batch froze when it was created.
      </p>
    </Shell>
  );
}
