import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { ChatCircleTextIcon } from "@phosphor-icons/react/dist/csr/ChatCircleText";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { InfoIcon } from "@phosphor-icons/react/dist/csr/Info";
import { MagnifyingGlassPlusIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlassPlus";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PuzzlePieceIcon } from "@phosphor-icons/react/dist/csr/PuzzlePiece";
import { useState } from "react";
import { Shell } from "./_Shell";
import { byReceipt } from "./_fixtures";
import { BuyerCard, ProofMockup, StateTag, go } from "./_parts";
import "./_states.css";

export const meta = {
  title: "Order · buyer asked for changes · v2",
  viewport: "laptop",
  description:
    "The buyer's reply was captured and classified as changes; revision 1, auto-edited with their notes, waits beside the proof they saw.",
};

const order = byReceipt("4270811257");
const sent = order.candidates[1]; // revision 0: the proof Marco saw
const edited = order.candidates[0]; // revision 1: edited with his note
const NOTE = "Can her eyes be greener like the photo?";

function Version({ name, when, design, isNew }: { name: string; when: string; design: string; isNew?: boolean }) {
  return (
    <div className={isNew ? "co-st-version co-st-version--new" : "co-st-version"}>
      <div className="co-st-version__head">
        <span className="co-st-version__name">{name}</span>
        <span className="co-muted">{when}</span>
      </div>
      <div className="co-st-version__stage">
        <ProofMockup shirt={order.shirt} design={design} />
        <div className="co-st-zoom" style={{ backgroundImage: `url(${design})` }} role="img" aria-label={`Eyes in ${name}, enlarged`}>
        <span className="co-st-zoom__label">
          <MagnifyingGlassPlusIcon aria-hidden="true" />
          Eyes, 3×
        </span>
        </div>
      </div>
    </div>
  );
}

type Reading = "changes" | "approval" | "question";
const READING: Record<Reading, string> = {
  changes: "changes requested",
  approval: "approval",
  question: "a question",
};

export default function OrderChanges() {
  const [reading, setReading] = useState<Reading>("changes");
  const others = (Object.keys(READING) as Reading[]).filter((r) => r !== reading);
  return (
    <Shell>
      <div className="co-st">
        <div className="page-head">
          <button type="button" className="back-crumb" data-goto={go("orders")}>
            <ArrowLeftIcon aria-hidden="true" />
            Orders
          </button>
          <h1 className="page-head__title co-num">Order #{order.receipt}</h1>
          <StateTag state={order.state} />
          <span className="page-head__meta">
            {order.buyer} · {order.listing} · placed {order.placed.toLowerCase()}
          </span>
        </div>

        <div className="co-order">
          <aside>
            <BuyerCard order={order} />
          </aside>

          <div>
            <section className="co-panel">
              <div className="co-st-panel-head">
                <h2 className="co-panel__title">Marco replied</h2>
                <button type="button" className="btn btn-ghost co-st-headlink" data-goto="etsy-extension/reply-captured">
                  Open conversation
                  <ArrowSquareOutIcon aria-hidden="true" />
                </button>
              </div>
              <blockquote className="co-reply co-st-reply">
                {NOTE}
                <footer>
                  <ChatCircleTextIcon aria-hidden="true" />
                  Etsy Messages ·
                  <PuzzlePieceIcon aria-hidden="true" />
                  captured by the Etsy extension 25 minutes ago
                </footer>
              </blockquote>
              <div className="co-st-classify">
                <span className="co-st-classify__label">
                  <CheckCircleIcon weight="fill" aria-hidden="true" />
                  Classified: {READING[reading]}
                </span>
                <span className="co-st-classify__alt">
                  <span className="co-muted co-small">Not right? Mark as</span>
                  {others.map((r) => (
                    <button key={r} type="button" className="co-st-chip" onClick={() => setReading(r)}>
                      {r[0].toUpperCase() + r.slice(1)}
                    </button>
                  ))}
                </span>
              </div>
            </section>

            <section className="co-panel">
              <div className="co-st-panel-head">
                <h2 className="co-panel__title">Edited proof</h2>
                <span className="co-st-meter">
                  <span className="co-st-meter__bar" aria-hidden="true">
                    <span className="is-used" />
                    <span />
                  </span>
                  1 of 2 revisions used
                </span>
              </div>
              <div className="co-st-compare">
                <Version name="Revision 0" when="Sent 9:12 AM · what Marco saw" design={sent.image} />
                <span className="co-st-compare__arrow" aria-hidden="true">
                  <ArrowRightIcon size={20} />
                </span>
                <Version name="Revision 1" when={`Edited 20 min ago · ${edited.model}`} design={edited.image} isNew />
              </div>
              <ul className="co-checks co-st-checks">
                <li className="co-check--ok">
                  <CheckCircleIcon size={17} weight="fill" aria-hidden="true" />
                  <span>Eyes now green, matching the photo</span>
                </li>
                <li className="co-check--ok">
                  <CheckCircleIcon size={17} weight="fill" aria-hidden="true" />
                  <span>Text check passed: no text, and none was asked for</span>
                </li>
              </ul>
              <div className="co-actions co-st-divided">
                <div className="co-st-actions-split">
                  <button type="button" className="btn btn-primary" data-goto={go("orders")}>
                    <PaperPlaneTiltIcon aria-hidden="true" />
                    Send revised proof
                  </button>
                  <span className="co-muted co-small">Attaches revision 1 and its mockup in Etsy; you press Send.</span>
                  <button type="button" className="btn btn-ghost co-st-push">
                    <ArrowsClockwiseIcon aria-hidden="true" />
                    Regenerate from scratch
                  </button>
                </div>
              </div>
              <div className="co-st-edit-again">
                <div className="field co-st-notes">
                  <label htmlFor="edit-notes">Not quite right? Edit revision 1 again with these notes</label>
                  <textarea id="edit-notes" defaultValue={NOTE} />
                </div>
                <button type="button" className="btn btn-secondary">
                  <PencilSimpleIcon aria-hidden="true" />
                  Edit again with notes
                </button>
              </div>
              <p className="co-st-hint">
                <InfoIcon aria-hidden="true" />
                <span>
                  An edit uses revision 2 of 2. Typo fixes always regenerate instead of editing, so the lettering comes out clean.
                </span>
              </p>
            </section>
          </div>
        </div>
      </div>
    </Shell>
  );
}
