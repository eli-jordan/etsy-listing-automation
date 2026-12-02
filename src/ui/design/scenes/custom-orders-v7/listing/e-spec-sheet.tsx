import type { ReactNode } from "react";
import { Shell } from "../_Shell";
import { BriefField, EditorHead, ReferenceUpload, SkillCovers } from "./_parts";
import { ProofMockupInline, ProofsPerOrder, RunBar, SampleDetail, SampleForm, SampleStrip, SetupProvider, SharedQuestions, useSetup } from "./_setup";

export const meta = {
  title: "Listing editor · E · spec sheet with sample dock · v7",
  viewport: "laptop",
  description:
    "Customisation as a numbered spec sheet under Inputs and Outputs headings, with a sample dock on the right that stays in view: run, the selected sample's proofs and answers, and the strip.",
};

export default function ListingE({ adding, selected }: { adding?: boolean; selected?: string } = {}) {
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

function Row({ n, title, help, stack = false, children }: { n: number; title: string; help: string; stack?: boolean; children: ReactNode }) {
  return (
    <section className={stack ? "lse-row lse-row--stack" : "lse-row"} aria-label={title}>
      <div className="lse-row__label">
        <span className="lse-row__title">
          <span className="ls-num">{n}</span>
          {title}
        </span>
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
        <Row n={1} title="Buyer questions" help="What the buyer fills in on Etsy.">
          <SharedQuestions />
        </Row>
        <Row n={2} title="Style" help="A reference image and a short brief. The design skill handles the rest.">
          <ReferenceUpload size="sm" />
          <BriefField rows={5} />
          <SkillCovers compact />
        </Row>

        <div className="lse-group">
          <h2>Outputs</h2>
          <span className="le-help">What every order gets</span>
        </div>
        <Row n={3} title="Proofs per order" help="How many to pick from, and which model makes each.">
          <ProofsPerOrder />
        </Row>
        <Row n={4} title="Proof mockup" help="The shirt photo the proof is shown on, in the colour each buyer ordered." stack>
          <ProofMockupInline />
        </Row>
      </div>

      <aside className="lse-dock" aria-label="Samples">
        <div className="lse-dock__head">
          <span className="ls-num">5</span>
          <h2>Samples</h2>
        </div>
        {draft ? (
          <SampleForm />
        ) : (
          <>
            <RunBar />
            <SampleDetail compact />
            <SampleStrip size={52} />
          </>
        )}
      </aside>
    </div>
  );
}
