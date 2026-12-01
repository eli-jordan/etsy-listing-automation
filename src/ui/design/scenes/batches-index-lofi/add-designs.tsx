import { Shell } from "./_Shell";
import { batches, stagedDesigns } from "./_fixtures";
import { BATCH_PAGE, SCENE } from "./_parts";

export const meta = {
  title: "Add designs to a batch · staging",
  viewport: "laptop",
  description:
    "Wireframe: the usual staging page in append mode. Six PNGs bound for an existing batch, its frozen template copy, the 25-per-upload cap and a name clash.",
};

export default function AddDesignsStaging() {
  const batch = batches.find((b) => b.id === "b-bhm")!;
  return (
    <Shell home={`${SCENE}/d-table-styled`}>
      <div className="wf-head">
        <span className="wf-crumb" data-goto={`${SCENE}/d-table-styled`}>
          Batches
        </span>
        <span className="wf-faint">/</span>
        <span className="wf-crumb" data-goto={BATCH_PAGE}>
          {batch.label}
        </span>
        <span className="wf-faint">/</span>
        <h1>Add designs</h1>
        <span className="wf-spacer" />
        <button type="button" className="wf-btn wf-btn--ghost" data-goto={`${SCENE}/d-table-styled`}>
          Discard
        </button>
        <button type="button" className="wf-btn wf-btn--primary" data-goto={BATCH_PAGE}>
          Add {stagedDesigns.length} listings to batch
        </button>
      </div>

      <div className="wf-note" style={{ marginBottom: 12 }}>
        These become rows 15–20 of <strong>{batch.label}</strong>. They use the batch's copy of{" "}
        <strong>{batch.listingTemplate}</strong>, frozen {batch.frozenAt}; edits made to the template since then
        don't apply. Their briefs join the batch's AI queue after the rows already there.
      </div>

      <div className="wf-row" style={{ marginBottom: 8 }}>
        <h2>{stagedDesigns.length} designs staged</h2>
        <span className="wf-muted wf-small">of 25 per upload · kept for 7 days if you leave</span>
        <span className="wf-spacer" />
        <button type="button" className="wf-btn wf-btn--small wf-btn--ghost">
          Add more PNGs
        </button>
      </div>

      <table className="wf-table">
        <thead>
          <tr>
            <th>Design</th>
            <th>Listing name</th>
            <th> </th>
            <th className="wf-end"> </th>
          </tr>
        </thead>
        <tbody>
          {stagedDesigns.map((d) => (
            <tr key={d.file}>
              <td>
                <span className="wf-row">
                  <span className="wf-img" style={{ width: 40, height: 40 }}>
                    design
                  </span>
                  <span className="wf-muted wf-small">{d.file}</span>
                </span>
              </td>
              <td>
                <input className="wf-input" defaultValue={d.name} aria-label={`Listing name for ${d.file}`} />
              </td>
              <td className="wf-small" style={{ maxWidth: 320 }}>
                {d.clash && <span className="wf-alert" style={{ whiteSpace: "normal" }}>{d.clash}</span>}
              </td>
              <td className="wf-end">
                <button type="button" className="wf-btn wf-btn--small wf-btn--ghost">
                  Remove
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="wf-banner" style={{ marginTop: 16 }}>
        <strong>If an upload has more than 25 designs</strong>
        <span className="wf-small">
          “This upload has 31 PNGs. A batch takes up to 25 at a time: choose 25 now and add the rest after.” Nothing
          is staged until the upload fits.
        </span>
      </div>
    </Shell>
  );
}
