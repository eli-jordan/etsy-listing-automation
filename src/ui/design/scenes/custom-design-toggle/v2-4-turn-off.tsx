import { EditorFrame } from "./_Editor";
import { COLOURS, LISTING, PROFILE, SIZES } from "./_fixtures";
import { EmptyStrip, KeptNotice, StripToggle } from "./_parts";
import { Shirt } from "./_Shirt";
import { VariantsPane } from "./_Variants";

export const meta = {
  title: "V2 Toggle · switched off",
  viewport: "laptop",
  description: "Variation 2 switched off on a listing with samples: no dialog; the empty picker returns and a line says what was kept, with Delete them.",
};

const ivory = COLOURS[1]!;

export default function Frame() {
  return (
    <EditorFrame
      name={LISTING}
      custom={false}
      issues={[{ severity: "block", tab: "variants", where: "Design", message: "No design is chosen for this listing yet" }]}
      top={
        <StripToggle on={false}>
          <KeptNotice />
          <EmptyStrip colours={COLOURS.filter((c) => c.enabled).map((c) => c.name)} profile={PROFILE} />
        </StripToggle>
      }
    >
      <VariantsPane
        profile={PROFILE}
        sizes={SIZES}
        colours={COLOURS}
        previewed="ivory"
        stage={<Shirt colour={ivory.swatch} artwork={null} label="ivory on the preview template, no design chosen" />}
      />
    </EditorFrame>
  );
}
