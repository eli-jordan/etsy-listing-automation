import { type ReactNode, useEffect, useRef, useState } from "react";
import type { CustomListing } from "../../api/customListings";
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
import { EMPTY_CUSTOM } from "./perOrder";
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
   * current questions. */
  samples: (custom: CustomListing) => ReactNode;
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
  const ref = custom.style_reference;
  const design = referenceDesign(detail.name, ref ?? null);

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
          {design === null ? (
            <p className="le-help">Upload a style reference to preview the proof mockup on it.</p>
          ) : (
            <ProofMockupSummary
              design={design}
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
          <WideDialog title="Proof mockup" onClose={() => setPicking(false)}>
            {picker(design)}
          </WideDialog>
        ))}

      {/* Stays in view beside the sheet (interactions, *Samples*). */}
      <aside className="lse-dock" aria-label="Samples">
        {samples(custom)}
      </aside>
    </div>
  );
}

/** The proof mockup as one row: the template on the reference, in the colour samples are
 * shown in, its picker a dialog (or on a phone a sheet) away. */
function ProofMockupSummary({
  design,
  colours,
  value,
  onChange,
}: {
  design: string;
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
        src={mockupPreviewUrl(design, value.template, colour, value.position)}
        alt={`${value.template} mockup`}
      />
      <span className="lse-mock-sum__text">
        <strong className="lse-mock-sum__name">{value.template}</strong>
        <span className="le-help">
          {`Shown in the colour each buyer ordered · ${value.position == null ? "default position" : "position adjusted"}`}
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

/** The reference as a mockup design: `./` is the listing's folder, anything else is rooted at
 * the workspace, as the listing model reads it. */
function referenceDesign(listing: string, ref: string | null): string | null {
  if (ref === null) return null;
  if (!ref.startsWith("./")) return ref;
  return listing === "" ? null : listingDesign(listing, ref.slice(2));
}
