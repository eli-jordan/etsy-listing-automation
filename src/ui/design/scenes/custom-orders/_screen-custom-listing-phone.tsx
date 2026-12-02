import "../../../src/phone/index.css";
import { DotsThreeIcon } from "@phosphor-icons/react/dist/csr/DotsThree";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useState, type ReactNode } from "react";
import { StatusTag } from "../../../src/components/StatusTag";
import { Shell } from "./_Shell";
import { BriefField, LISTING, ReferenceUpload } from "./listing/_parts";
import { ProofMockupInline, ProofMockupSummary, ProofsPerOrder, RunBar, SampleDetail, SampleForm, SampleStrip, SetupProvider, SharedQuestions, useSetup } from "./listing/_setup";
import "./_phone.css";

export const meta = {
  title: "Custom listing setup · phone",
  viewport: "mobile",
  description:
    "The listing's Customisation tab on a phone: Inputs, Outputs, then Samples. Upright it is one column; on its side the samples sit beside the setup. Add sample and the proof mockup open as sheets.",
};

const isLandscape = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(orientation: landscape) and (max-height: 500px)").matches;

/** `adding`/`mockup`/`samplesOnly` let a harness open a sheet or show the samples directly; the prototype uses the defaults. */
export default function CustomListingPhone({ adding, mockup, samplesOnly }: { adding?: boolean; mockup?: boolean; samplesOnly?: boolean } = {}) {
  return (
    <SetupProvider adding={adding}>
      <Shell active="listings" phone>
        <div className="editor">
          <PhoneEditorHead />
          <div className="tabs seg">
            <div className="seg-opt">Variants</div>
            <div className="seg-opt">Pricing</div>
            <div className="seg-opt">Images</div>
            <div className="seg-opt">Details</div>
            <div className="seg-opt seg-opt--on">Customisation</div>
          </div>
          <Body openMockup={mockup} samplesOnly={samplesOnly} />
        </div>
      </Shell>
    </SetupProvider>
  );
}

function PhoneEditorHead() {
  return (
    <div className="page-head page-head--editor">
      <span className="page-head__crumb" data-route="custom-orders/listings" style={{ cursor: "pointer" }}>
        Listings
      </span>
      <button type="button" className="head-more" aria-label="More actions">
        <DotsThreeIcon weight="bold" />
      </button>
      <h1 className="page-head__title">{LISTING.name}</h1>
      <span className="tag tag-accent status-tag">Custom</span>
      <StatusTag status="dirty" />
      <span className="page-head__meta">
        <span className="page-head__saved">
          <span className="page-head__dot" aria-hidden="true" />
          {LISTING.saved}
        </span>
      </span>
      <div className="page-head__actions">
        <button type="button" className="btn btn-primary">
          Deploy &rarr;
        </button>
      </div>
    </div>
  );
}

function Sec({ title, help, children }: { title: string; help: string; children: ReactNode }) {
  return (
    <section className="lsp-sec" aria-label={title}>
      <h3>{title}</h3>
      <span className="le-help">{help}</span>
      {children}
    </section>
  );
}

function Body({ openMockup = false, samplesOnly = false }: { openMockup?: boolean; samplesOnly?: boolean }) {
  const { draft, setDraft, samples } = useSetup();
  const [mockup, setMockup] = useState(openMockup);
  const [landscape] = useState(isLandscape);
  return (
    <div className={["lsp", landscape && "lsp--land", samplesOnly && "lsp--samples-only"].filter(Boolean).join(" ")}>
      <div className="lsp-cols">
        <div className="lsp-main">
          <div className="lsp-group">
            <h2>Inputs</h2>
            <span className="le-help">What every order starts from</span>
          </div>
          <Sec title="Buyer questions" help="What the buyer fills in on Etsy.">
            <SharedQuestions />
          </Sec>
          <Sec title="Style" help="A reference image and a short brief.">
            <ReferenceUpload size="sm" />
            <BriefField rows={6} />
          </Sec>

          <div className="lsp-group">
            <h2>Outputs</h2>
            <span className="le-help">What every order gets</span>
          </div>
          <Sec title="Proofs per order" help="The proofs you pick from, and which model makes each.">
            <ProofsPerOrder />
          </Sec>
          <Sec title="Proof mockup" help="The shirt photo the proof is shown on, in the colour each buyer ordered.">
            <ProofMockupSummary onChange={() => setMockup(true)} />
          </Sec>
        </div>

        <section className="lsp-samples" aria-label="Samples">
          <div className="lsp-samples__head">
            <h2>Samples</h2>
            <RunBar />
          </div>
          <SampleDetail dock />
          <SampleStrip size={56} />
        </section>
      </div>

      {mockup && (
        <Sheet title="Proof mockup" onClose={() => setMockup(false)} className="lsp-mock-sheet">
          <ProofMockupInline />
        </Sheet>
      )}
      {draft && (
        <Sheet title={samples.some((x) => x.id === draft.id) ? "Edit sample" : "Add sample"} onClose={() => setDraft(null)} className="lsp-form-sheet" hideDone>
          <SampleForm />
        </Sheet>
      )}
    </div>
  );
}

/** A full-screen sheet, as tools open on the order page. */
function Sheet({ title, onClose, className, hideDone = false, children }: { title: string; onClose: () => void; className?: string; hideDone?: boolean; children: ReactNode }) {
  return (
    <div className={["oxp-sheet", className].filter(Boolean).join(" ")} role="dialog" aria-label={title}>
      <div className="oxp-sheet__head">
        <button type="button" className="oxp-sheet__close" aria-label="Close" onClick={onClose}>
          <XIcon aria-hidden="true" />
        </button>
        <h2>{title}</h2>
        {!hideDone && (
          <button type="button" className="btn btn-secondary btn-sm oxp-sheet__done" onClick={onClose}>
            Done
          </button>
        )}
      </div>
      <div className="oxp-sheet__body">{children}</div>
    </div>
  );
}
