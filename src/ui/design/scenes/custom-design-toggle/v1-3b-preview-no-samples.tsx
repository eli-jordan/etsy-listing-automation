import { EditorFrame } from "./_Editor";
import { COLOURS, LISTING, PROFILE, SIZES } from "./_fixtures";
import { CustomSummary, SampleChips, SourceSwitch } from "./_parts";
import { Shirt } from "./_Shirt";
import { VariantsPane } from "./_Variants";

export const meta = {
  title: "V1 Mode switch · no samples",
  viewport: "laptop",
  description: "Variation 1 before any sample: the shirt shows an empty print area and the chip row offers only Add sample.",
};

const black = COLOURS[0]!;

export default function Frame() {
  return (
    <EditorFrame
      name={LISTING}
      custom
      top={
        <SourceSwitch custom>
          <CustomSummary style questions={2} samples={0} />
        </SourceSwitch>
      }
    >
      <VariantsPane
        profile={PROFILE}
        sizes={SIZES}
        colours={COLOURS}
        previewed="black"
        stage={<Shirt colour={black.swatch} artwork={null} label="black on the preview template, nothing printed yet" placeholder="The design made for each order prints here" />}
        below={<SampleChips samples={[]} selected={null} />}
      />
    </EditorFrame>
  );
}
