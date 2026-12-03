import { EditorFrame } from "./_Editor";
import { COLOURS, LISTING, PROFILE, SAMPLES, SIZES } from "./_fixtures";
import { KindLine, SampleStage, StarredCard } from "./_parts";
import { VariantsPane } from "./_Variants";

export const meta = {
  title: "V3 Up front · sample preview",
  viewport: "laptop",
  description: "Variation 3, Variants tab: the stage prints the listing's starred sample; the star is set on the Customisation tab, shown here read-only.",
};

const navy = COLOURS[4]!;
const calico = SAMPLES[2]!;

export default function Frame() {
  return (
    <EditorFrame name={LISTING} custom top={<KindLine />}>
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
