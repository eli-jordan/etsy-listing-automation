import { Page, go } from "./_parts";

export const meta = {
  title: "Buyer purchases",
  viewport: "laptop",
  description: "Wireframe. The fake checkout: listing, variant, the listing's own questions, note and photo make a fake receipt; intake runs at once.",
};

function Field({ label, value, kind }: { label: string; value: string; kind?: "select" | "area" | "file" }) {
  return (
    <>
      <span>{label}</span>
      {kind === "file" ? (
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <div className="wf-box" style={{ width: 56, height: 56 }}>photo</div>
          <button type="button" className="wf-btn">Choose photo…</button>
          <span className="wf-mute wf-small">or leave empty to test the "needs photo" path</span>
        </div>
      ) : (
        <div className={`wf-input${kind === "select" ? " wf-input--select" : kind === "area" ? " wf-input--area" : ""}`}>{value}</div>
      )}
    </>
  );
}

export default function Frame() {
  return (
    <Page path="/simulator/purchase">
      <div className="wf-page">
        <div>
          <span className="wf-link wf-small" data-goto={go("inbox")}>← Inbox</span>
          <h1 className="wf-h1">New buyer purchase</h1>
          <div className="wf-mute">Makes a fake Etsy receipt in the test app. Nothing is sold or charged on Etsy.</div>
        </div>
        <div className="wf-fieldset">
          <h2 className="wf-h2">Buyer</h2>
          <Field label="Name" value="Maya R." />
          <Field label="Country" value="United Kingdom" kind="select" />
        </div>
        <div className="wf-fieldset">
          <h2 className="wf-h2">What they bought</h2>
          <Field label="Custom listing" value="Custom pet portrait tee · watercolour (deployed)" kind="select" />
          <Field label="Colour" value="Heather Dust" kind="select" />
          <Field label="Size" value="M" kind="select" />
        </div>
        <div className="wf-fieldset">
          <h2 className="wf-h2">Personalisation <span className="wf-mute" style={{ fontWeight: 400 }}>· this listing's questions</span></h2>
          <Field label="Pet's name" value="Biscuit" />
          <Field label="Background" value="Wildflowers" kind="select" />
          <Field label="Photo of your pet" value="" kind="file" />
        </div>
        <div className="wf-fieldset">
          <h2 className="wf-h2">Note to seller <span className="wf-mute" style={{ fontWeight: 400 }}>· optional, arrives as the checkout message</span></h2>
          <Field label="Message" value="It's a birthday present for my sister, she's obsessed with him!" kind="area" />
        </div>
        <div className="wf-actions">
          <button type="button" className="wf-btn wf-btn--primary" data-goto={go("seller")}>Place fake order</button>
          <button type="button" className="wf-btn" data-goto={go("inbox")}>Cancel</button>
          <span className="wf-mute wf-small">Then opens Maya's conversation. The photo check starts as a real design run.</span>
        </div>
      </div>
    </Page>
  );
}
