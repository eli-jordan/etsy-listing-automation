import { EditorFrame } from "./_Editor";
import { COLOURS, LISTING, PROFILE, SAMPLES, SIZES } from "./_fixtures";
import { CustomSummary, SampleChips, SampleStage, SourceSwitch } from "./_parts";
import { VariantsPane } from "./_Variants";

export const meta = {
  title: "V1 Mode switch · sample preview",
  viewport: "laptop",
  description: "Variation 1, Variants tab: the stage prints a sample; chips under it pick the sample and a small switch the proof. Preview only, nothing saved.",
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
