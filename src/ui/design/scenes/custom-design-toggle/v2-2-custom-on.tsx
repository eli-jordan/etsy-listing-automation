import { EditorFrame } from "./_Editor";
import { NEW_CUSTOM_ISSUES, SIZES } from "./_fixtures";
import { FoldedStrip, NoProfileStage, StripToggle } from "./_parts";
import { VariantsPane } from "./_Variants";

export const meta = {
  title: "V2 Toggle · custom on",
  viewport: "laptop",
  description: "Variation 2 with the switch on: the picker folds to one line pointing at the Customisation tab, which joins the strip.",
};

export default function Frame() {
  return (
    <EditorFrame
      name=""
      custom
      freshTab
      issues={NEW_CUSTOM_ISSUES}
      top={
        <StripToggle on>
          <FoldedStrip />
        </StripToggle>
      }
    >
      <VariantsPane profile={null} sizes={SIZES} colours={[]} previewed={null} stage={<NoProfileStage />} />
    </EditorFrame>
  );
}
