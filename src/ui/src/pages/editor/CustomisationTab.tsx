import type { ReactNode } from "react";
import type { CustomListing } from "../../api/customListings";
import { listingDesign } from "../../api/mockupPreviews";
import { MockupPicker } from "../../mockups/MockupPicker";
import type { ListingDetail } from "../../types";
import { ProofsPerOrder } from "./customisation/ProofsPerOrder";
import { QuestionsEditor } from "./customisation/QuestionsEditor";
import { BriefField, StyleReference } from "./customisation/StyleFields";
import "./customisation/customisation.css";

const EMPTY: CustomListing = {
  brief: "",
  style_reference: null,
  questions: [],
  proofs: [{ model: "nano-banana-2.1" }, { model: "gpt-image-2" }],
  proof_mockup: null,
};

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
  /** PR 19's samples panel: the whole dock, its `.lse-dock__head` (the Samples heading
   * and the run bar) included, given the `custom:` block as edited so far, so its form
   * asks the current questions. Until it lands the dock says what samples are for. */
  samples?: (custom: CustomListing) => ReactNode;
}) {
  const custom = detail.custom ?? EMPTY;
  const save = (patch: Partial<CustomListing>) => onUpdate({ custom: { ...custom, ...patch } });
  const commit = (patch: Partial<CustomListing>) => {
    save(patch);
    onFlush();
  };
  const ref = custom.style_reference;
  // The mockup preview prints a file among the listing's own, so a reference kept in its folder.
  const design =
    detail.name !== "" && ref?.startsWith("./") ? listingDesign(detail.name, ref.slice(2)) : null;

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
        <Row
          title="Proof mockup"
          help="The shirt photo the proof is shown on, in the colour each buyer ordered."
          stack
        >
          {design === null ? (
            <p className="le-help">Upload a style reference to preview the proof mockup on it.</p>
          ) : (
            <MockupPicker
              mode="listing"
              colours={detail.colors}
              design={design}
              value={custom.proof_mockup ?? null}
              onChange={(proof_mockup) => commit({ proof_mockup })}
            />
          )}
        </Row>
      </div>

      {/* Stays in view beside the sheet (interactions, *Samples*). */}
      <aside className="lse-dock" aria-label="Samples">
        {samples === undefined ? (
          <>
            <div className="lse-dock__head">
              <h2>Samples</h2>
            </div>
            <p className="le-help">
              Samples are pretend orders for checking this setup before you deploy.
            </p>
          </>
        ) : (
          samples(custom)
        )}
      </aside>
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

function Row({
  title,
  help,
  stack = false,
  children,
}: {
  title: string;
  help: string;
  stack?: boolean;
  children: ReactNode;
}) {
  return (
    <section className={stack ? "lse-row lse-row--stack" : "lse-row"} aria-label={title}>
      <div className="lse-row__label">
        <span className="lse-row__title">{title}</span>
        <span className="le-help">{help}</span>
      </div>
      <div className="lse-row__body">{children}</div>
    </section>
  );
}
