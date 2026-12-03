import { EditorFrame } from "./_Editor";
import { NEW_LISTING_ISSUES, SIZES } from "./_fixtures";
import { EmptyStrip, NoProfileStage, StripToggle } from "./_parts";
import { VariantsPane } from "./_Variants";

export const meta = {
  title: "V2 Toggle · new listing",
  viewport: "laptop",
  description: "Variation 2, a new listing: the real design strip with a Custom design per order switch beside its heading, off.",
};

export default function Frame() {
  return (
    <EditorFrame
      name=""
      custom={false}
      issues={NEW_LISTING_ISSUES}
      top={
        <StripToggle on={false}>
          <EmptyStrip />
        </StripToggle>
      }
    >
      <VariantsPane profile={null} sizes={SIZES} colours={[]} previewed={null} stage={<NoProfileStage />} />
    </EditorFrame>
  );
}
