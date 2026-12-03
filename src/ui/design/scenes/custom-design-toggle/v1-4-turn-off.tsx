import { ConfirmDialog } from "../../../src/components/ConfirmDialog";
import { EditorFrame } from "./_Editor";
import { COLOURS, LISTING, PROFILE, SAMPLES, SIZES } from "./_fixtures";
import { CustomSummary, SampleChips, SampleStage, SourceSwitch } from "./_parts";
import { VariantsPane } from "./_Variants";

export const meta = {
  title: "V1 Mode switch · back to one file",
  viewport: "laptop",
  description: "Variation 1: picking One design file on a listing with samples asks first; the setup and samples are kept, unused.",
};

const black = COLOURS[0]!;
const golden = SAMPLES[1]!;

export default function Frame() {
  return (
    <EditorFrame
      name={LISTING}
      custom
      top={
        <SourceSwitch custom>
          <CustomSummary style questions={2} samples={3} />
        </SourceSwitch>
      }
      overlay={
        <ConfirmDialog
          title="Print one design file instead?"
          confirmLabel="Use one design file"
          details="Kept in listing.yaml as the custom: block, and in listings/western-pet-portrait/samples/. The deploy check skips them while the listing prints one file. Once a listing is deployed it can't change between the two: a custom listing's Etsy listing has no Printify product behind it."
          onConfirm={() => {}}
          onCancel={() => {}}
        >
          <p className="cdt-dialog-text">
            Orders will print the file you choose. The style, the 2 buyer questions and the 3 samples stay with the listing, unused, so switching back brings them all back.
          </p>
        </ConfirmDialog>
      }
    >
      <VariantsPane
        profile={PROFILE}
        sizes={SIZES}
        colours={COLOURS}
        previewed="black"
        stage={<SampleStage colour={black} sample={golden} />}
        below={<SampleChips samples={SAMPLES} selected="s2" />}
      />
    </EditorFrame>
  );
}
