import { CustomisationTab } from "../../../src/pages/editor/CustomisationTab";
import type { ListingDetail } from "../../../src/types";
import { EditorFrame } from "./_Editor";
import { NEW_CUSTOM_ISSUES } from "./_fixtures";
import { KindLine } from "./_parts";

export const meta = {
  title: "V3 Up front · custom chosen",
  viewport: "laptop",
  description: "Variation 3 after A design per order: no picker, a kind line with Change, and the editor opens on the real Customisation tab.",
};

const detail = { name: "", kind: "custom", colors: [], custom: null, issues: NEW_CUSTOM_ISSUES } as unknown as ListingDetail;

export default function Frame() {
  return (
    <EditorFrame name="" custom issues={NEW_CUSTOM_ISSUES} tab="customisation" top={<KindLine />}>
      <CustomisationTab detail={detail} onUpdate={() => {}} onFlush={() => {}} />
    </EditorFrame>
  );
}
