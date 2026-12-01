import { UploadSimpleIcon } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { Shell } from "./_Shell";
import { batches, progressLine, selectedRows, type BatchFixture } from "./_fixtures";
import { ADD, BATCH_PAGE, Failures, NEW_BATCH, SCENE, StatusTag } from "./_parts";

export const meta = {
  title: "Batches · C · List and detail",
  viewport: "laptop",
  description:
    "Wireframe, direction C: batches listed on the left, the selected batch's summary on the right with Add designs, retry and a drop zone to append.",
};

const GROUPS: { title: string; match: (b: BatchFixture) => boolean }[] = [
  { title: "Needs you", match: (b) => b.failures > 0 || b.status === "staging" || b.status === "stopped" },
  { title: "In progress", match: (b) => b.failures === 0 && (b.status === "drafting" || b.status === "in_review") },
  { title: "Complete", match: (b) => b.status === "complete" },
];

const BRIEF: Record<string, string> = {
  drafted: "✓ Brief, market research and SEO done",
  drafting: "◌ ",
  queued: "Queued",
  failed: "",
};

export default function BatchesListDetail() {
  const selected = batches[0];
  return (
    <Shell home={`${SCENE}/c-list-detail`}>
      <div className="wf-head">
        <h1>Batches</h1>
        <span className="wf-head__meta">8 batches</span>
        <span className="wf-spacer" />
        <button type="button" className="wf-btn wf-btn--primary" data-goto={NEW_BATCH}>
          New batch
        </button>
      </div>

      <div className="wf-split">
        <div className="wf-list">
          <div className="wf-search">Search batches or templates</div>
          {GROUPS.map((g) => (
            <div key={g.title}>
              <div className="wf-list__group">{g.title}</div>
              {batches.filter(g.match).map((b) => (
                <div key={b.id} className={b.id === selected.id ? "wf-item wf-item--on" : "wf-item"}>
                  <div className="wf-row">
                    <strong>{b.label}</strong>
                    <span className="wf-spacer" />
                    <StatusTag batch={b} />
                  </div>
                  <span className="wf-small wf-muted">
                    {b.listingTemplate} · {b.created}
                  </span>
                  <span className="wf-small wf-muted">{progressLine(b)}</span>
                  <Failures batch={b} />
                </div>
              ))}
            </div>
          ))}
        </div>

        <div className="wf-detail">
          <div className="wf-row">
            <h2 style={{ fontSize: 18 }}>{selected.label}</h2>
            <StatusTag batch={selected} />
            <span className="wf-spacer" />
            <button type="button" className="wf-btn" data-goto={ADD}>
              + Add designs
            </button>
            <button type="button" className="wf-btn wf-btn--ghost">
              Cancel batch
            </button>
            <button type="button" className="wf-btn wf-btn--primary" data-goto={BATCH_PAGE}>
              Open batch
            </button>
          </div>
          <span className="wf-small wf-muted">
            Created {selected.created} from {selected.listingTemplate}. New designs use this batch's copy of the
            template, frozen {selected.frozenAt}, not later edits.
          </span>

          <div className="wf-bar wf-bar--wide">
            <span style={{ width: `${(selected.drafted / selected.listings) * 100}%` }} />
          </div>
          <div className="wf-counts">
            <span>
              <strong>{selected.drafted}</strong> drafted
            </span>
            <span>
              <strong>1</strong> drafting
            </span>
            <span>
              <strong>4</strong> queued
            </span>
            <span className="wf-alert">{selected.failures} need retry</span>
            <span className="wf-spacer" />
            <span>
              <strong>
                {selected.reviewed} of {selected.listings}
              </strong>{" "}
              reviewed · <strong>{selected.live}</strong> live
            </span>
            <button type="button" className="wf-btn wf-btn--small">
              Retry 2 failed
            </button>
          </div>

          <table className="wf-table">
            <thead>
              <tr>
                <th>Listing</th>
                <th>AI brief</th>
                <th>Status</th>
                <th>Reviewed</th>
              </tr>
            </thead>
            <tbody>
              {selectedRows.map((r) => (
                <tr key={r.name} className="wf-tr--link" data-goto="batch-create-lofi/listing-from-batch">
                  <td>
                    <span className="wf-row">
                      <span className="wf-img" style={{ width: 28, height: 28 }}>
                        art
                      </span>
                      <button type="button" className="wf-link" data-goto="batch-create-lofi/listing-from-batch">
                        {r.name}
                      </button>
                    </span>
                  </td>
                  <td className={r.brief === "failed" ? "wf-alert" : "wf-small"} style={{ whiteSpace: "normal" }}>
                    {BRIEF[r.brief]}
                    {r.note}
                  </td>
                  <td className="wf-muted">{r.listing}</td>
                  <td>{r.reviewed ? "✓ Reviewed" : <span className="wf-faint">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" className="wf-link" style={{ fontWeight: 400 }} data-goto={BATCH_PAGE}>
            Show all 18 listings on the batch page
          </button>

          <div className="wf-drop" data-goto={ADD}>
            <UploadSimpleIcon size={16} />
            <strong>Drop PNGs or a ZIP to add them to this batch</strong>
            <span className="wf-small">Up to 25 designs per upload. You check names on the staging page first.</span>
          </div>
        </div>
      </div>
    </Shell>
  );
}
