import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { SwapIcon } from "@phosphor-icons/react/dist/csr/Swap";
import { useState } from "react";
import { StatusTag } from "../../../src/components/StatusTag";
import { MockupPicker } from "./_snapshot/_MockupPicker";
import { Shell } from "./_Shell";
import { LISTING_COLOURS, LISTING_MOCKUP, MOCKUP_TEMPLATES } from "./_fixtures";
import {
  FulfilmentStrip,
  LISTING,
  PROMPT,
  PromptChecks,
  QuestionList,
  SAMPLES,
  SampleCard,
  SlotList,
  VariableChips,
} from "./_listing";

export const meta = {
  title: "Custom listing setup · v5",
  viewport: "laptop",
  description: "The listing editor's Custom design section: prompt, style reference, buyer questions, proof mockup, candidate models and sample previews.",
};

export default function CustomListing() {
  const [mockup, setMockup] = useState(LISTING_MOCKUP.Western);
  return (
    <Shell active="listings">
      <div className="editor">
        <div className="page-head page-head--editor">
          <span className="page-head__crumb" data-goto="custom-orders-v5/listings" style={{ cursor: "pointer" }}>Listings</span>
          <span className="page-head__sep">/</span>
          <h1 className="page-head__title">{LISTING.name}</h1>
          <span className="tag tag-accent">Custom</span>
          <StatusTag status="dirty" />
          <span className="page-head__meta">
            <span className="page-head__saved">
              <span className="page-head__dot" aria-hidden="true" />
              {LISTING.saved}
            </span>
          </span>
          <div className="page-head__actions">
            <button type="button" className="btn btn-primary">
              Deploy changes &rarr;
            </button>
          </div>
        </div>

        <div className="tabs seg">
          <div className="seg-opt">Variants</div>
          <div className="seg-opt">Pricing</div>
          <div className="seg-opt">Listing Images</div>
          <div className="seg-opt">Listing Details</div>
          <div className="seg-opt seg-opt--on">Custom design</div>
        </div>

        <div className="cl-layout">
          <div className="cl-main">
            <fieldset className="cl-set">
              <legend>Style</legend>
              <div className="cl-style">
                <div className="field">
                  <label htmlFor="cl-prompt" className="cl-label">
                    Prompt <span className="co-num">903 / 4,000</span>
                  </label>
                  <textarea id="cl-prompt" className="cl-prompt" rows={9} defaultValue={PROMPT} spellCheck={false} />
                </div>
                <div className="field cl-ref">
                  <label>Style reference</label>
                  <span className="cl-ref__frame">
                    <img className="cl-ref__img" src={LISTING.reference} alt="Style reference: a beagle in a western badge, no lettering" />
                    <button type="button" className="cl-ref__swap" aria-label="Replace the style reference">
                      <SwapIcon />
                    </button>
                  </span>
                  <span className="cl-ok co-small">
                    <CheckCircleIcon weight="fill" aria-hidden="true" />
                    No lettering
                  </span>
                  <span className="cl-ref__note">Describe lettering in the prompt instead</span>
                </div>
              </div>
              <div className="cl-under">
                <VariableChips />
              </div>
              <PromptChecks />
            </fieldset>

            <fieldset className="cl-set">
              <legend>Buyer questions</legend>
              <QuestionList />
            </fieldset>

            <fieldset className="cl-set">
              <legend>Proof mockup</legend>
              <MockupPicker
                title="Mockup template"
                templates={MOCKUP_TEMPLATES}
                colours={LISTING_COLOURS}
                artwork={SAMPLES[0].design}
                value={mockup}
                onChange={setMockup}
                scope="Every order on this listing starts from this. You can still adjust it on one order."
              />
            </fieldset>

            <FulfilmentStrip />
          </div>

          <aside className="cl-rail">
            <fieldset className="cl-set">
              <legend>Sample previews</legend>
              <div className="cl-samples-head">
                <div className="seg cl-seg" role="radiogroup" aria-label="Model">
                  <span className="seg-opt">Nano Banana 2.1</span>
                  <span className="seg-opt seg-opt--on">GPT Image 2</span>
                </div>
                <button type="button" className="btn btn-ghost cl-add">
                  <PlusIcon weight="bold" aria-hidden="true" /> Add pet
                </button>
              </div>
              <div className="cl-samples">
                {SAMPLES.map((s) => (
                  <SampleCard key={s.pet} s={s} />
                ))}
              </div>
              <div className="cl-run">
                <button type="button" className="btn btn-primary cl-run__btn">
                  <PlayIcon weight="fill" aria-hidden="true" /> Run samples
                </button>
                <span className="co-small co-muted co-num">
                  About $0.08 per sample
                  <br />
                  Last run today 10:42
                </span>
              </div>
            </fieldset>

            <fieldset className="cl-set">
              <legend>Candidates</legend>
              <SlotList />
            </fieldset>
          </aside>
        </div>
      </div>
    </Shell>
  );
}
