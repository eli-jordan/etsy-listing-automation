import type { ReactNode } from "react";
import { Shell } from "../_Shell";
import { BriefField, EditorHead, ReferenceUpload, SkillCovers } from "./_parts";
import { ProofMockupInline, ProofsPerOrder, RunBar, SampleDetail, SampleForm, SampleStrip, SetupProvider, SharedQuestions, useSetup } from "./_setup";

export const meta = {
  title: "Listing editor · F · recipe pipeline · v7",
  viewport: "laptop",
  description:
    "Customisation as a recipe: a pinned pipeline (Buyer gives, In this style, Each order gets, Proofs look like, Try it) sums up each step and jumps to it; the steps stack below with the sample strip last.",
};

export default function ListingF({ adding, selected }: { adding?: boolean; selected?: string } = {}) {
  return (
    <SetupProvider adding={adding} selected={selected}>
      <Shell active="listings">
        <div className="editor">
          <EditorHead />
          <Recipe />
        </div>
      </Shell>
    </SetupProvider>
  );
}

const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

function Step({ n, title, sum, target, warn }: { n: number; title: string; sum: string; target: string; warn?: boolean }) {
  return (
    <button type="button" className={warn ? "lsf-step lsf-step--warn" : "lsf-step"} onClick={() => jump(target)}>
      <span className="lsf-step__top">
        <span className="ls-num">{n}</span>
        {title}
      </span>
      <span className="lsf-step__sum">{sum}</span>
    </button>
  );
}

function Sec({ id, n, title, help, children }: { id: string; n: number; title: string; help: string; children: ReactNode }) {
  return (
    <section id={id} className="lsf-sec" aria-label={title}>
      <div className="lsf-sec__label">
        <h2>
          <span className="ls-num">{n}</span>
          {title}
        </h2>
        <span className="le-help">{help}</span>
      </div>
      <div className="lsf-sec__body">{children}</div>
    </section>
  );
}

function Recipe() {
  const { questions, slots, perOrder, mockup, samples, draft } = useSetup();
  const warnings = samples.filter((s) => s.proofs.some((p) => p.warning)).length;
  const notRun = samples.filter((s) => !s.proofs.length).length;
  const gives = questions.map((q) => (q.type === "photo" ? "a photo" : q.text.split(" (")[0].toLowerCase())).join(", ");
  const tried = notRun ? `${notRun} not run yet` : warnings ? `${samples.length} samples · ${warnings} warning` : `${samples.length} samples`;
  return (
    <div className="lsf">
      <nav className="lsf-pipe" aria-label="Setup steps">
        <span className="lsf-pipe__group lsf-pipe__group--in">Inputs</span>
        <span className="lsf-pipe__group lsf-pipe__group--out">Outputs</span>
        <Step n={1} title="Buyer gives" target="lsf-q" sum={gives} />
        <Step n={2} title="In this style" target="lsf-style" sum="Western woodcut badge" />
        <Step n={3} title="Each order gets" target="lsf-proofs" sum={`${slots.length} proofs · $${perOrder.toFixed(2)}`} />
        <Step n={4} title="Proofs look like" target="lsf-mock" sum={mockup.template} />
        <Step n={5} title="Try it" target="lsf-try" warn={warnings > 0 || notRun > 0} sum={tried} />
      </nav>

      <p className="lsf-group lsf-group--in">Inputs</p>
      <Sec id="lsf-q" n={1} title="Buyer gives" help="The questions the buyer answers on Etsy. Each answer fills a {variable} in the brief.">
        <SharedQuestions />
      </Sec>
      <Sec id="lsf-style" n={2} title="In this style" help="A reference image and a short brief. The design skill handles the rest.">
        <div className="lsf-style">
          <div className="lsf-sec__body">
            <BriefField rows={6} />
            <SkillCovers compact />
          </div>
          <ReferenceUpload size="sm" />
        </div>
      </Sec>

      <p className="lsf-group lsf-group--out">Outputs</p>
      <Sec id="lsf-proofs" n={3} title="Each order gets" help="How many proofs you pick from for every order, and which model makes each.">
        <ProofsPerOrder />
      </Sec>
      <Sec id="lsf-mock" n={4} title="Proofs look like" help="The shirt photo every proof is shown on, in the buyer's colour.">
        <ProofMockupInline />
      </Sec>
      <Sec id="lsf-try" n={5} title="Try it" help="Pretend orders. Each answers every buyer question, and the design agent makes their proofs the way it will for real orders.">
        <div className="lsf-samples">
          {draft ? (
            <SampleForm />
          ) : (
            <>
              <RunBar />
              <SampleDetail />
            </>
          )}
          <SampleStrip size={64} />
        </div>
      </Sec>
    </div>
  );
}
