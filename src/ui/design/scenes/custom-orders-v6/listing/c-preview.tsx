import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useState } from "react";
import { Shell } from "../_Shell";
import { BriefField, EditorHead, ModelsEditor, ProofMockup, QuestionsEditor, ReferenceUpload, SUMMARY, SampleRun, SkillCovers } from "./_parts";

export const meta = {
  title: "Listing editor · C · brief + live samples · v6",
  viewport: "laptop",
  description:
    "Customisation tab with the inputs in a narrow left column and sample designs large on the right, so every change is checked by looking. Proof mockup opens as a dialog.",
};

export default function ListingC() {
  const [mockup, setMockup] = useState(false);
  return (
    <Shell active="listings">
      <div className="editor">
        <EditorHead />
        <div className="lec">
          <div className="lec-form">
            <div className="lec-block">
              <BriefField rows={8} />
              <SkillCovers compact />
            </div>
            <ReferenceUpload size="sm" />
            <div className="lec-block">
              <div className="lec-block__head">
                <h2 className="lec-block__title">Buyer questions</h2>
              </div>
              <QuestionsEditor />
            </div>
            <div className="lec-block">
              <div className="lec-block__head">
                <h2 className="lec-block__title">Models</h2>
              </div>
              <ModelsEditor compact />
            </div>
            <div className="lec-block">
              <div className="lec-block__head">
                <h2 className="lec-block__title">Proof mockup</h2>
              </div>
              <div className="lec-row">
                <span>{SUMMARY.mockup}</span>
                <button type="button" className="le-link" onClick={() => setMockup(true)}>
                  Change
                </button>
              </div>
            </div>
          </div>

          <section className="lec-preview" aria-label="Sample previews">
            <div className="lec-preview__head">
              <h2 className="lec-preview__title">Sample previews</h2>
              <span className="le-help">What the design agent makes from this setup</span>
            </div>
            <SampleRun cols={2} big />
          </section>
        </div>

        {mockup && (
          <div className="lec-modal-root">
            <div className="modal-backdrop" onClick={() => setMockup(false)} />
            <div className="lec-modal" role="dialog" aria-label="Proof mockup">
              <div className="lec-modal__head">
                <h2>Proof mockup</h2>
                <button type="button" className="lec-close" aria-label="Close" onClick={() => setMockup(false)}>
                  <XIcon aria-hidden="true" />
                </button>
              </div>
              <div className="lec-modal__body">
                <ProofMockup />
              </div>
              <div className="lec-modal__foot">
                <button type="button" className="btn btn-secondary" onClick={() => setMockup(false)}>
                  Done
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Shell>
  );
}
