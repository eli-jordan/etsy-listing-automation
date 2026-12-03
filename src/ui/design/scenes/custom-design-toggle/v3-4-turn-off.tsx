import { ConfirmDialog } from "../../../src/components/ConfirmDialog";
import { EditorFrame } from "./_Editor";
import { COLOURS, LISTING, PROFILE, SAMPLES, SIZES } from "./_fixtures";
import { KindLine, SampleStage, StarredCard } from "./_parts";
import { VariantsPane } from "./_Variants";

export const meta = {
  title: "V3 Up front · change kind",
  viewport: "laptop",
  description: "Variation 3: Change on the kind line opens a dialog that makes the seller decide whether the setup and samples are kept or deleted.",
};

const navy = COLOURS[4]!;
const calico = SAMPLES[2]!;

export default function Frame() {
  return (
    <EditorFrame
      name={LISTING}
      custom
      top={<KindLine />}
      overlay={
        <ConfirmDialog
          title="Make this a finished-design listing?"
          confirmLabel="Change to a finished design"
          details="Only before the first deploy. Once deployed, a custom listing's Etsy listing has no Printify product behind it, so the engine refuses to switch it; make a new listing instead."
          onConfirm={() => {}}
          onCancel={() => {}}
        >
          <p className="cdt-dialog-text">You will pick a design file next. What should happen to the custom design setup?</p>
          <div className="cdt-choice" role="radiogroup">
            <label className="cdt-choice__opt">
              <input type="radio" name="setup" defaultChecked />
              <span>
                Keep it for later
                <small>The style, 2 buyer questions and 3 samples stay in the listing folder, unused.</small>
              </span>
            </label>
            <label className="cdt-choice__opt">
              <input type="radio" name="setup" />
              <span>
                Delete it
                <small>Removes the custom block and the 3 samples with their proofs. Can't be undone.</small>
              </span>
            </label>
          </div>
        </ConfirmDialog>
      }
    >
      <VariantsPane
        profile={PROFILE}
        sizes={SIZES}
        colours={COLOURS}
        previewed="navy"
        stage={<SampleStage colour={navy} sample={calico} />}
        below={<StarredCard colour={navy} sample={calico} samples={SAMPLES} />}
      />
    </EditorFrame>
  );
}
