import { useState, type ReactNode } from "react";
import { Shell } from "../_Shell";
import { BriefField, EditorHead, ModelsEditor, ProofMockup, QuestionsEditor, ReferenceUpload, SUMMARY, SampleRun, SkillCovers } from "./_parts";

export const meta = {
  title: "Listing editor · A · one column · v6",
  viewport: "laptop",
  description:
    "Customisation tab as one column of five numbered sections. One opens at a time; closed ones show a one-line summary.",
};

type Id = "style" | "questions" | "models" | "mockup" | "samples";

function Section({ n, id, title, open, onOpen, children }: { n: number; id: Id; title: string; open: Id | null; onOpen: (id: Id | null) => void; children: ReactNode }) {
  const isOpen = open === id;
  return (
    <section className={isOpen ? "lea-sec lea-sec--open" : "lea-sec"}>
      <button type="button" className="lea-sec__head" aria-expanded={isOpen} onClick={() => onOpen(isOpen ? null : id)}>
        <span className="lea-sec__n">{n}</span>
        <span className="lea-sec__title">
          {title}
          {!isOpen && <span className="lea-sec__sum">{SUMMARY[id]}</span>}
        </span>
        <span className="lea-sec__edit">{isOpen ? "Close" : "Edit"}</span>
      </button>
      {isOpen && <div className="lea-sec__body">{children}</div>}
    </section>
  );
}

export default function ListingA() {
  const [open, setOpen] = useState<Id | null>("style");
  const p = { open, onOpen: setOpen };
  return (
    <Shell active="listings">
      <div className="editor">
        <EditorHead />
        <div className="lea">
          <Section n={1} id="style" title="Style" {...p}>
            <BriefField rows={5} />
            <ReferenceUpload />
            <SkillCovers compact />
          </Section>
          <Section n={2} id="questions" title="Buyer questions" {...p}>
            <QuestionsEditor />
          </Section>
          <Section n={3} id="models" title="Models" {...p}>
            <ModelsEditor />
          </Section>
          <Section n={4} id="mockup" title="Proof mockup" {...p}>
            <ProofMockup />
          </Section>
          <Section n={5} id="samples" title="Sample previews" {...p}>
            <SampleRun cols={4} />
          </Section>
        </div>
      </div>
    </Shell>
  );
}
