import type { ReactNode } from "react";
import { Shell } from "./_Shell";
import { BriefField, EditorHead, ReferenceUpload, SkillCovers } from "./listing/_parts";
import { ProofMockupInline, ProofsPerOrder, RunBar, SampleDetail, SampleForm, SampleStrip, SetupProvider, SharedQuestions, useSetup } from "./listing/_setup";

export const meta = {
  title: "Custom listing setup · v8",
  viewport: "laptop",
  description:
    "The listing's Customisation tab as a spec sheet: Inputs (buyer questions, style), Outputs (proofs per order, proof mockup), and a samples panel that stays in view.",
};

/** `adding`/`selected` let a harness open a state directly; the canvas uses the defaults. */
export default function CustomListing({ adding, selected }: { adding?: boolean; selected?: string } = {}) {
  return (
    <SetupProvider adding={adding} selected={selected}>
      <Shell active="listings">
        <div className="editor">
          <EditorHead />
          <Sheet />
        </div>
      </Shell>
    </SetupProvider>
  );
}

function Row({ title, help, stack = false, children }: { title: string; help: string; stack?: boolean; children: ReactNode }) {
  return (
    <section className={stack ? "lse-row lse-row--stack" : "lse-row"} aria-label={title}>
      <div className="lse-row__label">
        <span className="lse-row__title">{title}</span>
        <span className="le-help">{help}</span>
      </div>
      <div className="lse-row__body">{children}</div>
    </section>
  );
}

function Sheet() {
  const { draft } = useSetup();
  return (
    <div className="lse">
      <div className="lse-sheet">
        <div className="lse-group">
          <h2>Inputs</h2>
          <span className="le-help">What every order starts from</span>
        </div>
        <Row title="Buyer questions" help="What the buyer fills in on Etsy.">
          <SharedQuestions />
        </Row>
        <Row title="Style" help="A reference image and a short brief. The design skill handles the rest.">
          <ReferenceUpload size="sm" />
          <BriefField rows={5} />
          <SkillCovers compact />
        </Row>

        <div className="lse-group">
          <h2>Outputs</h2>
          <span className="le-help">What every order gets</span>
        </div>
        <Row title="Proofs per order" help="The proofs you pick from, and which model makes each.">
          <ProofsPerOrder />
        </Row>
        <Row title="Proof mockup" help="The shirt photo the proof is shown on, in the colour each buyer ordered." stack>
          <ProofMockupInline />
        </Row>
      </div>

      <aside className="lse-dock" aria-label="Samples">
        <div className="lse-dock__head">
          <h2>Samples</h2>
          <span className="le-help">Pretend orders, to see what buyers will get</span>
        </div>
        {draft ? (
          <SampleForm />
        ) : (
          <>
            <RunBar />
            <SampleDetail dock />
            <SampleStrip size={60} />
          </>
        )}
      </aside>
    </div>
  );
}
