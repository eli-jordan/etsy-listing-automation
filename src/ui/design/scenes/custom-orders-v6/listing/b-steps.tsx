import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { useState, type ReactNode } from "react";
import { Shell } from "../_Shell";
import { BriefField, EditorHead, ModelsEditor, ProofMockup, QuestionsEditor, ReferenceUpload, SUMMARY, SampleRun, SkillCovers } from "./_parts";

export const meta = {
  title: "Listing editor · B · guided steps · v6",
  viewport: "laptop",
  description:
    "Customisation tab as five steps with a checklist on the left. One step fills the page, with Back and Next.",
};

type Id = keyof typeof SUMMARY;

const STEPS: { id: Id; name: string; lede: string; body: () => ReactNode }[] = [
  {
    id: "style",
    name: "Style",
    lede: "What this design looks like. Keep it to the look; the design skill handles the technical rules.",
    body: () => (
      <>
        <div className="leb-style">
          <BriefField rows={9} />
          <ReferenceUpload size="sm" />
        </div>
        <SkillCovers />
      </>
    ),
  },
  { id: "questions", name: "Buyer questions", lede: "What the buyer fills in on Etsy when they order. Click a question to edit it.", body: () => <QuestionsEditor /> },
  { id: "models", name: "Models", lede: "Which image models the design agent runs for each order.", body: () => <ModelsEditor compact /> },
  { id: "mockup", name: "Proof mockup", lede: "The shirt photo every proof starts on, in the colour the buyer ordered.", body: () => <ProofMockup /> },
  { id: "samples", name: "Test with samples", lede: "Run the design agent on sample photos to check the style before you publish.", body: () => <SampleRun cols={4} /> },
];

export default function ListingB() {
  const [at, setAt] = useState(0);
  const step = STEPS[at];
  return (
    <Shell active="listings">
      <div className="editor">
        <EditorHead />
        <div className="leb">
          <ol className="leb-steps" aria-label="Setup steps">
            {STEPS.map((s, i) => (
              <li key={s.id}>
                <button type="button" className={["leb-step", i === at ? "leb-step--on" : "", i !== at && s.id !== "samples" ? "leb-step--done" : ""].join(" ")} onClick={() => setAt(i)}>
                  <span className="leb-step__dot">{i !== at && s.id !== "samples" ? <CheckIcon weight="bold" size={12} /> : i + 1}</span>
                  <span>
                    <span className="leb-step__name">{s.name}</span>
                    <span className="leb-step__sum">{SUMMARY[s.id]}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <div className="leb-pane">
            <h2 className="leb-pane__title">{step.name}</h2>
            <p className="leb-pane__lede">{step.lede}</p>
            {step.body()}
            <div className="leb-pane__nav">
              <button type="button" className="btn btn-ghost" disabled={at === 0} onClick={() => setAt(at - 1)}>
                &larr; Back
              </button>
              {at < STEPS.length - 1 ? (
                <button type="button" className="btn btn-secondary" onClick={() => setAt(at + 1)}>
                  Next: {STEPS[at + 1].name} &rarr;
                </button>
              ) : (
                <span className="le-help">Done? Deploy changes at the top.</span>
              )}
            </div>
          </div>
        </div>
      </div>
    </Shell>
  );
}
