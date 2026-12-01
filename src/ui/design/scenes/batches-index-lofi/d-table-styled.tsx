import { BatchStatusTag } from "../../../src/pages/batches/BatchStatusTag";
import { Shell } from "./_Shell";
import { batches, type BatchFixture } from "./_fixtures";
import { ADD, NEW_BATCH, SCENE, openTarget } from "./_parts";

export const meta = {
  title: "Batches · D · Table, app style",
  viewport: "laptop",
  description:
    "Direction A in the app's own styles, without the progress column: one table row per batch, New batch in the head and Add designs on each row.",
};

function Failures({ batch }: { batch: BatchFixture }) {
  if (batch.failures === 0) return null;
  return (
    <span className="bc-status bc-status--error" style={{ marginLeft: 8 }}>
      <span className="bc-dot bc-dot--error" style={{ marginTop: 5 }} />
      {batch.failures} {batch.failures === 1 ? "needs" : "need"} retry
    </span>
  );
}

export default function BatchesTableStyled() {
  return (
    <Shell home={`${SCENE}/d-table-styled`} styled>
      <div className="page-head">
        <h1 className="page-head__title">Batches</h1>
        <span className="page-head__meta">{batches.length} shown</span>
        <div className="page-head__actions">
          <button type="button" className="btn btn-primary" data-goto={NEW_BATCH}>
            + New batch
          </button>
        </div>
      </div>

      <div className="toolbar">
        <input className="input toolbar__search" type="text" placeholder="Search batches…" readOnly />
        <label className="toolbar__filter">
          <span className="toolbar__filter-label">Status</span>
          <select className="input" defaultValue="all">
            <option value="all">All</option>
            <option>Staging</option>
            <option>Drafting</option>
            <option>Stopped</option>
            <option>In review</option>
            <option>Complete</option>
          </select>
        </label>
        <label className="toolbar__filter">
          <span className="toolbar__filter-label">Template</span>
          <select className="input" defaultValue="any">
            <option value="any">Any</option>
            <option>heavyweight-tee</option>
            <option>everyday-tee</option>
            <option>trail-hoodie</option>
          </select>
        </label>
      </div>

      <table className="listings bc-table">
        <thead>
          <tr>
            <th>Batch</th>
            <th>Status</th>
            <th>Template</th>
            <th>Listings</th>
            <th>Created</th>
            <th className="listings__actions"> </th>
          </tr>
        </thead>
        <tbody>
          {batches.map((b) => (
            <tr key={b.id} className="bc-tr--link" data-goto={openTarget(b)}>
              <td style={{ whiteSpace: "nowrap" }}>
                <span className="listing-row__link" data-goto={openTarget(b)}>
                  {b.label}
                </span>
              </td>
              <td style={{ whiteSpace: "nowrap" }}>
                <BatchStatusTag status={b.status} />
                <Failures batch={b} />
              </td>
              <td className="bc-muted" style={{ whiteSpace: "nowrap" }}>
                {b.listingTemplate}
              </td>
              <td>
                {b.kind === "staging" ? (
                  <span className="bc-muted">{b.designs} staged</span>
                ) : (
                  b.listings
                )}
              </td>
              <td className="bc-muted" style={{ whiteSpace: "nowrap" }}>
                {b.created}
              </td>
              <td className="listings__actions">
                {b.kind === "staging" ? (
                  <button type="button" className="btn btn-secondary" data-goto={openTarget(b)}>
                    Continue staging
                  </button>
                ) : (
                  <button type="button" className="btn btn-ghost" data-goto={ADD}>
                    + Add designs
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Shell>
  );
}
