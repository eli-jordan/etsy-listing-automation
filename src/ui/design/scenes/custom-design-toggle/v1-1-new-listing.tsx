import { EditorFrame } from "./_Editor";
import { NEW_LISTING_ISSUES, SIZES } from "./_fixtures";
import { EmptyStrip, NoProfileStage, SourceSwitch } from "./_parts";
import { VariantsPane } from "./_Variants";

export const meta = {
  title: "V1 Mode switch · new listing",
  viewport: "laptop",
  description: "Variation 1, a new listing: the switch (One design file / Designed per order, no heading) sits on the real picker, on One design file. Built.",
};

export default function Frame() {
  return (
    <EditorFrame
      name=""
      custom={false}
      issues={NEW_LISTING_ISSUES}
      top={
        <SourceSwitch custom={false}>
          <EmptyStrip />
        </SourceSwitch>
      }
    >
      <VariantsPane profile={null} sizes={SIZES} colours={[]} previewed={null} stage={<NoProfileStage />} />
    </EditorFrame>
  );
}
