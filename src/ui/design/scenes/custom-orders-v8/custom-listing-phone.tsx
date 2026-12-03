import "../../../src/phone/index.css";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { DotsThreeIcon } from "@phosphor-icons/react/dist/csr/DotsThree";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import type { ReactNode } from "react";
import { StatusTag } from "../../../src/components/StatusTag";
import { Shell } from "./_Shell";
import {
  GarmentFacts,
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
  title: "Custom listing setup · phone · v8",
  viewport: "mobile",
  description: "The Customisation section of the listing editor on a phone.",
};

function Section({ title, peek, open, children }: { title: string; peek?: ReactNode; open?: boolean; children: ReactNode }) {
  return (
    <details className="clp-sec" open={open}>
      <summary>
        <span className="clp-sec__title">{title}</span>
        <span className="clp-sec__peek">{peek}</span>
        <CaretDownIcon className="clp-sec__caret" aria-hidden="true" />
      </summary>
      <div className="clp-sec__body">{children}</div>
    </details>
  );
}

export default function CustomListingPhone() {
  return (
    <Shell active="listings" phone>
      <div className="editor">
        <div className="page-head page-head--editor">
          <span className="page-head__crumb" data-goto="custom-orders-v8/listings-phone" style={{ cursor: "pointer" }}>Listings</span>
          <button type="button" className="head-more" aria-label="More actions">
            <DotsThreeIcon weight="bold" />
          </button>
          <h1 className="page-head__title">{LISTING.name}</h1>
          <span className="tag tag-accent status-tag">Custom</span>
          <StatusTag status="dirty" />
          <span className="page-head__meta">
            <span className="page-head__saved">
              <span className="page-head__dot" aria-hidden="true" />
              Saved 2 mins ago
            </span>
          </span>
          <div className="page-head__actions">
            <button type="button" className="btn btn-primary">
              Deploy &rarr;
            </button>
          </div>
        </div>

        <div className="tabs seg">
          <div className="seg-opt">Variants</div>
          <div className="seg-opt">Pricing</div>
          <div className="seg-opt">Images</div>
          <div className="seg-opt">Details</div>
          <div className="seg-opt seg-opt--on">Customisation</div>
        </div>

        <div className="clp-sections">
          <Section title="Sample previews" peek="GPT Image 2 · ran 10:42" open>
            <div className="clp-scroller">
              {SAMPLES.map((s) => (
                <SampleCard key={s.pet} s={s} />
              ))}
              <button type="button" className="cl-sample-add">
                <PlusIcon weight="bold" aria-hidden="true" />
                Add a pet
                <span className="co-muted co-small">up to 5</span>
              </button>
            </div>
            <div className="cl-run">
              <button type="button" className="btn btn-primary cl-run__btn">
                <PlayIcon weight="fill" aria-hidden="true" /> Run samples
              </button>
              <span className="co-small co-muted co-num">
                About $0.08 per sample
                <br />
                Become the listing photos
              </span>
            </div>
          </Section>

          <Section title="Prompt" peek="903 / 4,000" open>
            <textarea className="cl-prompt" aria-label="Prompt" defaultValue={PROMPT} spellCheck={false} />
            <div className="cl-under">
              <VariableChips />
            </div>
            <PromptChecks />
          </Section>

          <Section
            title="Style reference"
            peek={
              <span className="clp-peek-ref">
                <span className="cl-ok">
                  <CheckCircleIcon weight="fill" aria-hidden="true" />
                  No lettering
                </span>
                <img className="clp-ref-thumb" src={LISTING.reference} alt="" />
              </span>
            }
          >
            <div className="cl-ref__row">
              <img className="cl-ref__img" src={LISTING.reference} alt="Style reference: a beagle in a western badge, no lettering" />
              <div className="cl-ref__text">
                <span className="cl-mono">{LISTING.referenceFile}</span>
                <span className="co-small co-muted">
                  Describe lettering in the prompt instead: the models copy any text in the reference onto every design.
                </span>
                <span className="cl-ref__actions">
                  <button type="button" className="btn btn-secondary">
                    Replace image
                  </button>
                </span>
              </div>
            </div>
          </Section>

          <Section title="Buyer questions" peek="Pet photo, name">
            <QuestionList />
          </Section>

          <Section title="Candidates" peek="Nano Banana 2.1, GPT Image 2">
            <SlotList />
          </Section>

          <Section title="Fulfilment" peek="Comfort Colors 1717 · 3-7 days">
            <GarmentFacts />
          </Section>
        </div>
      </div>
    </Shell>
  );
}
