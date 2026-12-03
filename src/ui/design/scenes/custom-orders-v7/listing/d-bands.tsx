import { ArrowDownIcon } from "@phosphor-icons/react/dist/csr/ArrowDown";
import { useState } from "react";
import { Shell } from "../_Shell";
import { Dialog } from "./_dialog";
import { BriefField, EditorHead, ReferenceUpload, SkillCovers } from "./_parts";
import { ProofMockupInline, ProofMockupSummary, ProofsPerOrder, RunBar, SampleDetail, SampleForm, SampleStrip, SetupProvider, SharedQuestions, useSetup } from "./_setup";

export const meta = {
  title: "Listing editor · D · input and output bands · v7",
  viewport: "laptop",
  description:
    "Customisation on one page as two bands: Inputs (questions, style) flow into Outputs (proofs per order, proof mockup). Samples sit in a tray pinned to the bottom of the window.",
};

/** `adding` and `selected` let a harness open a state directly; the canvas uses the defaults. */
export default function ListingD({ adding, selected }: { adding?: boolean; selected?: string } = {}) {
  return (
    <SetupProvider adding={adding} selected={selected}>
      <Shell active="listings">
        <div className="editor">
          <EditorHead />
          <Bands />
        </div>
      </Shell>
    </SetupProvider>
  );
}

function Bands() {
  const { draft, setDraft } = useSetup();
  const [mockup, setMockup] = useState(false);
  return (
    <div className="lsd">
      <section className="lsd-band lsd-band--in" aria-label="Inputs">
        <div className="lsd-band__head">
          <span className="lsd-band__tag">Inputs</span>
          <h2>What each order starts from</h2>
        </div>
        <div className="lsd-band__grid">
          <div className="lsd-card">
            <h3>
              <span className="ls-num">1</span> Buyer questions
            </h3>
            <span className="le-help">What the buyer fills in on Etsy when they order.</span>
            <SharedQuestions />
          </div>
          <div className="lsd-card">
            <h3>
              <span className="ls-num">2</span> Style
            </h3>
            <ReferenceUpload size="sm" />
            <BriefField rows={5} />
            <SkillCovers compact />
          </div>
        </div>
      </section>

      <div className="lsd-flow">
        <span className="lsd-flow__arrow">
          <ArrowDownIcon weight="bold" aria-hidden="true" />
        </span>
        The design agent turns these into proofs for every order
      </div>

      <section className="lsd-band lsd-band--out" aria-label="Outputs">
        <div className="lsd-band__head">
          <span className="lsd-band__tag">Outputs</span>
          <h2>What each order gets</h2>
        </div>
        <div className="lsd-band__grid">
          <div className="lsd-card">
            <h3>
              <span className="ls-num">3</span> Proofs per order
            </h3>
            <ProofsPerOrder />
          </div>
          <div className="lsd-card">
            <h3>
              <span className="ls-num">4</span> Proof mockup
            </h3>
            <ProofMockupSummary onChange={() => setMockup(true)} />
          </div>
        </div>
      </section>

      <section className="lsd-tray" aria-label="Samples">
        <div className="lsd-tray__head">
          <h3 className="lsd-tray__title">
            <span className="ls-num">5</span> Samples
          </h3>
          <RunBar />
        </div>
        <div className="lsd-tray__body">
          <SampleStrip size={56} />
          <SampleDetail row />
        </div>
      </section>

      {draft && (
        <Dialog label="Add sample" onClose={() => setDraft(null)}>
          <SampleForm />
        </Dialog>
      )}
      {mockup && (
        <Dialog label="Proof mockup" wide onClose={() => setMockup(false)}>
          <ProofMockupInline />
        </Dialog>
      )}
    </div>
  );
}
