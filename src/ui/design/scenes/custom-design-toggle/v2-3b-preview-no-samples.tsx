import { EditorFrame } from "./_Editor";
import { COLOURS, LISTING, PROFILE, SIZES, STYLE_REFERENCE } from "./_fixtures";
import { FoldedStrip, StripToggle, StyleReferenceCard } from "./_parts";
import { Shirt } from "./_Shirt";
import { VariantsPane } from "./_Variants";

export const meta = {
  title: "V2 Toggle · no samples",
  viewport: "laptop",
  description: "Variation 2 before any sample: the stage prints the style reference, faded and labelled, so colours can still be judged.",
};

const ivory = COLOURS[1]!;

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
        stage={
          <>
            <Shirt colour={ivory.swatch} artwork={STYLE_REFERENCE} faded label="ivory on the preview template, printing the style reference" />
            <span className="cdt-stage__tag">Style reference · not a design</span>
          </>
        }
        below={<StyleReferenceCard />}
      />
    </EditorFrame>
  );
}
