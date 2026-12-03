import { EditorFrame } from "./_Editor";
import { COLOURS, LISTING, PROFILE, SAMPLES, SIZES } from "./_fixtures";
import { FoldedStrip, SampleMenuCard, SampleStage, StripToggle } from "./_parts";
import { VariantsPane } from "./_Variants";

export const meta = {
  title: "V2 Toggle · sample preview",
  viewport: "laptop",
  description: "Variation 2, Variants tab: the stage and every colour chip print the saved preview sample, picked from a menu in the card under the stage.",
};

const ivory = COLOURS[1]!;
const frenchie = SAMPLES[0]!;

export default function Frame() {
  return (
    <EditorFrame
      name={LISTING}
      custom
      top={
        <StripToggle on>
          <FoldedStrip />
        </StripToggle>
      }
    >
      <VariantsPane
        profile={PROFILE}
        sizes={SIZES}
        colours={COLOURS}
        previewed="ivory"
        chip={() => frenchie.proofs[1]!.image}
        stage={<SampleStage colour={ivory} sample={frenchie} />}
        below={<SampleMenuCard colour={ivory} sample={frenchie} samples={SAMPLES} />}
      />
    </EditorFrame>
  );
}
