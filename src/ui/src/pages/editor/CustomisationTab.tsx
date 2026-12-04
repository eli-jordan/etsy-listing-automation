import { type ReactNode, useEffect, useRef, useState } from "react";
import type { CustomListing } from "../../api/customListings";
import type { Sample } from "../../api/samples";
import { listingDesign, type MockupChoice, mockupPreviewUrl } from "../../api/mockupPreviews";
import { MockupPicker } from "../../mockups/MockupPicker";
import { useProofColour } from "../../mockups/useProofColour";
import { WideDialog } from "../../components/WideDialog";
import { PhoneScreen } from "../../phone/PhoneScreen";
import { useIsPhone } from "../../phone/usePhone";
import type { ListingDetail } from "../../types";
import { ProofsPerOrder } from "./customisation/ProofsPerOrder";
import { QuestionsEditor } from "./customisation/QuestionsEditor";
import { BriefField, StyleReference } from "./customisation/StyleFields";
import { EMPTY_CUSTOM, proofFile } from "./perOrder";
import "./customisation/customisation.css";

/**
 * A custom listing's Customisation tab (interactions, *Customisation tab*): one page in two
 * sections, **Inputs** (what every order starts from) and **Outputs** (what every order
 * gets), beside the samples panel. Every edit saves the whole `custom:` block through the
 * listing's autosave.
 */
export function CustomisationTab({
  detail,
  onUpdate,
  onFlush,
  samples,
}: {
  detail: ListingDetail;
  onUpdate: (patch: Record<string, unknown>) => void;
  onFlush: () => void;
  /** The samples panel: the whole dock, its `.lse-dock__head` (the Samples heading and the
   * run bar) included, given the `custom:` block as edited so far, so its form asks the
   * current questions, and `onSamples` to report the samples as they change. */
  samples: (custom: CustomListing, onSamples: (samples: readonly Sample[]) => void) => ReactNode;
}) {
  const custom = detail.custom ?? EMPTY_CUSTOM;
  const phone = useIsPhone();
  const [picking, setPicking] = useState(false);
  // The latest block, not this render's: a style reference upload answers after the seller may
  // have typed into the brief, and the patch replaces the whole block.
  const latest = useRef(custom);
  useEffect(() => {
    latest.current = custom;
  }, [custom]);
  const save = (patch: Partial<CustomListing>) =>
    onUpdate({ custom: { ...latest.current, ...patch } });
  const commit = (patch: Partial<CustomListing>) => {
    save(patch);
    onFlush();
  };
  const [loadedSamples, setLoadedSamples] = useState<readonly Sample[]>([]);
  const ref = custom.style_reference;
  // The proof mockup previews the first sample's proof, else the style reference.
  const shown = firstProof(loadedSamples);
  const preview: Preview | null =
    shown !== null && detail.name !== ""
      ? {
          design: listingDesign(
            detail.name,
            `samples/${shown.sample.id}/${proofFile(shown.proof)}`,
          ),
          on: `${shown.sample.label}'s proof`,
          version: shown.proof.made_at,
        }
      : withReference(referenceDesign(detail.name, ref ?? null));
  const design = preview?.design ?? null;

  const picker = (on: string) => (
    <MockupPicker
      mode="listing"
      colours={detail.colors}
      design={on}
      value={custom.proof_mockup ?? null}
      onChange={(proof_mockup) => commit({ proof_mockup })}
    />
  );

  return (
    <div className="lse">
      <div className="lse-sheet">
        <Group title="Inputs" help="What every order starts from" />
        <Row title="Buyer questions" help="What the buyer fills in on Etsy.">
          <QuestionsEditor
            questions={custom.questions}
            onChange={(questions) => commit({ questions })}
          />
        </Row>
        <Row
          title="Style"
          help="A reference image and a short brief. The design skill handles the rest."
        >
          <StyleReference
            listing={detail.name}
            value={ref ?? null}
            onChange={(style_reference) => commit({ style_reference })}
          />
          <BriefField value={custom.brief} onChange={(brief) => save({ brief })} onBlur={onFlush} />
        </Row>

        <Group title="Outputs" help="What every order gets" />
        <Row title="Proofs per order" help="The proofs you pick from, and which model makes each.">
          <ProofsPerOrder proofs={custom.proofs ?? []} onChange={(proofs) => commit({ proofs })} />
        </Row>
        <Row title="Proof mockup" help="The shirt photo each proof is shown on.">
          {preview === null ? (
            <p className="le-help">
              Upload a style reference or add a sample to preview the proof mockup on it.
            </p>
          ) : (
            <ProofMockupSummary
              preview={preview}
              colours={detail.colors}
              value={custom.proof_mockup ?? null}
              onChange={() => setPicking(true)}
            />
          )}
        </Row>
      </div>

      {/* The picker a sheet away on a phone, a wide dialog otherwise (interactions, *Proof
          mockup*). */}
      {picking &&
        design !== null &&
        (phone ? (
          <PhoneScreen
            title="Proof mockup"
            onClose={() => setPicking(false)}
            className="lse-sheet-screen"
          >
            {picker(design)}
          </PhoneScreen>
        ) : (
          <ProofMockupDialog
            design={design}
            colours={detail.colors}
            saved={custom.proof_mockup ?? null}
            onUse={(proof_mockup) => {
              if (JSON.stringify(proof_mockup) !== JSON.stringify(custom.proof_mockup ?? null))
                commit({ proof_mockup });
              setPicking(false);
            }}
            onClose={() => setPicking(false)}
          />
        ))}

      {/* Stays in view beside the sheet (interactions, *Samples*). */}
      <aside className="lse-dock" aria-label="Samples">
        {samples(custom, setLoadedSamples)}
      </aside>
    </div>
  );
}

/** The picker in a wide dialog: clicking a template picks it and drags adjust it, and only
 * Use this mockup saves (and only a change); Cancel, Escape and the backdrop leave the proof
 * mockup as it was. */
function ProofMockupDialog({
  design,
  colours,
  saved,
  onUse,
  onClose,
}: {
  design: string;
  colours: string[];
  saved: MockupChoice | null;
  onUse: (choice: MockupChoice) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<MockupChoice | null>(saved);
  return (
    <WideDialog
      title="Proof mockup"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={draft === null}
            onClick={() => draft !== null && onUse(draft)}
          >
            Use this mockup
          </button>
        </>
      }
    >
      <MockupPicker
        mode="listing"
        selectOnClick
        colours={colours}
        design={design}
        value={draft}
        onChange={(choice) => setDraft(choice)}
      />
    </WideDialog>
  );
}

/** The proof mockup as one row: the template on the reference, in the colour samples are
 * shown in, its picker a dialog (or on a phone a sheet) away. */
function ProofMockupSummary({
  preview,
  colours,
  value,
  onChange,
}: {
  preview: Preview;
  colours: string[];
  value: MockupChoice | null;
  onChange: () => void;
}) {
  const colour = useProofColour(value?.template, colours);
  if (value === null)
    return (
      <div className="lse-mock-sum">
        <span className="lse-mock-sum__text">
          <span className="le-help">No proof mockup yet.</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onChange}>
            Choose a mockup…
          </button>
        </span>
      </div>
    );
  return (
    <div className="lse-mock-sum">
      <img
        className="lse-mock-sum__img"
        src={previewUrl(preview, value, colour)}
        alt={`${value.template} mockup`}
      />
      <span className="lse-mock-sum__text">
        <strong className="lse-mock-sum__name">{value.template}</strong>
        <span className="le-help">
          {`Shown on ${preview.on}, in the colour each buyer ordered · ${value.position == null ? "default position" : "position adjusted"}`}
        </span>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onChange}>
          Change mockup…
        </button>
      </span>
    </div>
  );
}

function Group({ title, help }: { title: string; help: string }) {
  return (
    <div className="lse-group">
      <h2>{title}</h2>
      <span className="le-help">{help}</span>
    </div>
  );
}

function Row({ title, help, children }: { title: string; help: string; children: ReactNode }) {
  return (
    <section className="lse-row" aria-label={title}>
      <div className="lse-row__label">
        <span className="lse-row__title">{title}</span>
        <span className="le-help">{help}</span>
      </div>
      <div className="lse-row__body">{children}</div>
    </section>
  );
}

/** What the proof mockup previews: a workspace design, what to call it, and the version that
 * busts the preview's cache when a proof is made again. */
interface Preview {
  design: string;
  on: string;
  version: string | null;
}

/** The first proof of the first sample that has one, in sample order. */
function firstProof(
  samples: readonly Sample[],
): { sample: Sample; proof: Sample["proofs"][number] } | null {
  for (const sample of samples) {
    const proof = sample.proofs[0];
    if (proof !== undefined) return { sample, proof };
  }
  return null;
}

function withReference(design: string | null): Preview | null {
  return design === null ? null : { design, on: "the style reference", version: null };
}

function previewUrl(preview: Preview, value: MockupChoice, colour: string | null): string {
  const url = mockupPreviewUrl(preview.design, value.template, colour, value.position);
  return preview.version === null ? url : `${url}&v=${encodeURIComponent(preview.version)}`;
}

/** The reference as a mockup design: `./` is the listing's folder, anything else is rooted at
 * the workspace, as the listing model reads it. */
function referenceDesign(listing: string, ref: string | null): string | null {
  if (ref === null) return null;
  if (!ref.startsWith("./")) return ref;
  return listing === "" ? null : listingDesign(listing, ref.slice(2));
}
