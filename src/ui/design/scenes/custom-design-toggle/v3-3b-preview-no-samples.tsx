import { EditorFrame } from "./_Editor";
import { COLOURS, LISTING, PROFILE, SIZES } from "./_fixtures";
import { KindLine, NoSampleCard } from "./_parts";
import { Shirt } from "./_Shirt";
import { VariantsPane } from "./_Variants";

export const meta = {
  title: "V3 Up front · no samples",
  viewport: "laptop",
  description: "Variation 3 before any sample: an empty print area on the shirt and a card that sends the seller to make the first sample.",
};

const navy = COLOURS[4]!;

export default function Frame() {
  return (
    <EditorFrame
      name={LISTING}
      custom
      issues={[{ severity: "warn", tab: "variants", where: "Preview sample", message: "No sample yet, so the preview and Listing Images have no design to show" }]}
      top={<KindLine />}
    >
      <VariantsPane
        profile={PROFILE}
        sizes={SIZES}
        colours={COLOURS}
        previewed="navy"
        stage={<Shirt colour={navy.swatch} artwork={null} label="navy on the preview template, nothing printed yet" placeholder="Each buyer's design prints here" />}
        below={<NoSampleCard />}
      />
    </EditorFrame>
  );
}
