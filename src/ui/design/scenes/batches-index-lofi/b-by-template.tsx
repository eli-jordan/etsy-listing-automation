import { UploadSimpleIcon } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { Shell } from "./_Shell";
import { batches, templates } from "./_fixtures";
import { ADD, Failures, Meters, NEW_BATCH, SCENE, StatusTag, openTarget } from "./_parts";

export const meta = {
  title: "Batches · B · By template",
  viewport: "laptop",
  description:
    "Wireframe, direction B: batch cards grouped under their listing template, a drop zone per template to start one, and drop-on-card to add designs (one mid-drag).",
};

export default function BatchesByTemplate() {
  return (
    <Shell home={`${SCENE}/b-by-template`}>
      <div className="wf-head">
        <h1>Batches</h1>
        <span className="wf-head__meta">8 batches · grouped by listing template</span>
        <span className="wf-spacer" />
        <button type="button" className="wf-btn wf-btn--primary" data-goto={NEW_BATCH}>
          New batch
        </button>
      </div>

      {templates.map((t) => {
        const own = batches.filter((b) => b.listingTemplate === t.name);
        return (
          <section key={t.name} className="wf-section">
            <div className="wf-row" style={{ marginBottom: 8 }}>
              <h2>{t.name}</h2>
              <span className="wf-muted wf-small">
                {t.garment} · {t.colours} colours · {own.length} {own.length === 1 ? "batch" : "batches"}
              </span>
              <span className="wf-spacer" />
              <button type="button" className="wf-btn wf-btn--small wf-btn--ghost" data-goto="batch-create-lofi/template-variants">
                Edit template
              </button>
            </div>
            <div className="wf-cards">
              <div className="wf-drop" data-goto={NEW_BATCH} style={{ minHeight: 120 }}>
                <UploadSimpleIcon size={18} />
                <strong>New {t.name} batch</strong>
                <span className="wf-small">Drop up to 25 PNGs or a ZIP, or click to choose</span>
              </div>
              {own.map((b) => (
                <article key={b.id} className="wf-card" data-goto={openTarget(b)}>
                  <div className="wf-row">
                    <button type="button" className="wf-link" data-goto={openTarget(b)}>
                      {b.label}
                    </button>
                    <span className="wf-spacer" />
                    <StatusTag batch={b} />
                  </div>
                  <span className="wf-muted wf-small">
                    {b.created} · {b.kind === "staging" ? `${b.designs} designs` : `${b.listings} listings`}
                  </span>
                  <Meters batch={b} />
                  <div className="wf-row">
                    <Failures batch={b} />
                    <span className="wf-spacer" />
                    {b.kind === "staging" ? (
                      <button type="button" className="wf-btn wf-btn--small" data-goto={openTarget(b)}>
                        Continue staging
                      </button>
                    ) : (
                      <button type="button" className="wf-btn wf-btn--small wf-btn--ghost" data-goto={ADD}>
                        + Add designs
                      </button>
                    )}
                  </div>
                  {b.id === "b-bhm" && (
                    <div className="wf-card__overlay" data-goto={ADD}>
                      <UploadSimpleIcon size={18} />
                      <strong>Drop to add 6 designs to {b.label}</strong>
                      <span className="wf-small">
                        They use this batch's copy of {t.name} (frozen {b.frozenAt}). You review names before
                        anything is created.
                      </span>
                    </div>
                  )}
                </article>
              ))}
            </div>
          </section>
        );
      })}
    </Shell>
  );
}
