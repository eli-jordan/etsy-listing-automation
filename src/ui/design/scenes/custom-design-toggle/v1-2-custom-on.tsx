import { EditorFrame } from "./_Editor";
import { NEW_CUSTOM_ISSUES, SIZES } from "./_fixtures";
import { CustomSummary, NoProfileStage, SourceSwitch } from "./_parts";
import { VariantsPane } from "./_Variants";

export const meta = {
  title: "V1 Mode switch · custom on",
  viewport: "laptop",
  description: "Variation 1 after picking Designed per order: a setup summary replaces the picker and the Customisation tab joins the strip.",
};

export default function Frame() {
  return (
    <EditorFrame
      name=""
      custom
      freshTab
      issues={NEW_CUSTOM_ISSUES}
      top={
        <SourceSwitch custom>
          <CustomSummary style={false} questions={0} samples={0} />
        </SourceSwitch>
      }
    >
      <VariantsPane profile={null} sizes={SIZES} colours={[]} previewed={null} stage={<NoProfileStage />} />
    </EditorFrame>
  );
}
